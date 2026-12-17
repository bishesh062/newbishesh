/**
 * Authentication business logic: registration, login, token refresh with rotation, logout,
 * email verification and password reset. Controllers stay thin and call these functions.
 */
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { errors } from '../../common/errors.js';
import { generateToken, hashToken, safeEqualHex } from '../../common/utils/crypto.js';
import { ROLES, VERIFICATION_STATUS } from '../../common/permissions.js';
import { User } from '../users/user.model.js';
import { Session } from './session.model.js';
import { ActionToken, TOKEN_PURPOSES } from './actionToken.model.js';
import { signAccessToken } from './tokens.js';
import { PatientProfile } from '../patients/patientProfile.model.js';
import { PractitionerProfile } from '../practitioners/practitionerProfile.model.js';
import { queueEmail } from '../notifications/email.service.js';
import { passwordResetEmail, verificationEmail } from '../notifications/email.templates.js';
import { withoutDoctorTitle } from '../practitioners/practitioners.validators.js';

const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;
const REFRESH_GRACE_MS = 60_000; // tolerate two browser tabs refreshing at the same moment
const EMAIL_TOKEN_TTL_MS = 24 * 3600_000;
const RESET_TOKEN_TTL_MS = 3600_000;

let dummyHash;
/** Used when the email does not exist, so response time does not reveal registered emails. */
function getDummyHash() {
  dummyHash ??= bcrypt.hashSync('timing-equaliser-password-1', env.BCRYPT_ROUNDS);
  return dummyHash;
}

export function hashPassword(plain) {
  return bcrypt.hash(plain, env.BCRYPT_ROUNDS);
}

// ---------------------------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------------------------

/** Creates the base User. Used by patient, doctor and organisation registration. */
export async function createUserAccount({ name, email, phone, password, roles = [] }) {
  const existing = await User.exists({ email });
  if (existing) throw errors.conflict('An account with this email already exists. Try signing in instead.', 'EMAIL_TAKEN');
  const passwordHash = await hashPassword(password);
  try {
    return await User.create({ name, email, phone, passwordHash, roles, acceptedTermsAt: new Date() });
  } catch (err) {
    if (err?.code === 11000) throw errors.conflict('An account with this email already exists.', 'EMAIL_TAKEN');
    throw err;
  }
}

/**
 * Runs `work` after the user exists; if it fails the user is deleted again, so a half-finished
 * registration never leaves an orphan account. (Multi-document transactions would need a replica
 * set, which a local single-node MongoDB does not provide.)
 */
export async function withNewUser(userInput, work) {
  const user = await createUserAccount(userInput);
  let result;
  try {
    result = await work(user);
  } catch (err) {
    await User.deleteOne({ _id: user._id });
    throw err;
  }
  try {
    await sendVerificationEmail(user);
  } catch (err) {
    // The account is valid; the user can request another verification email later.
    logger.error({ err, userId: String(user._id) }, 'Could not queue verification email');
  }
  return result ?? user;
}

export function registerPatient(input) {
  return withNewUser({ ...input, roles: [ROLES.PATIENT] }, async (user) => {
    await PatientProfile.create({ user: user._id, dateOfBirth: input.dateOfBirth, sex: input.sex });
    return user;
  });
}

export function registerPractitioner(input) {
  return withNewUser({ ...input, roles: [ROLES.DOCTOR] }, async (user) => {
    await PractitionerProfile.create({
      user: user._id,
      displayName: withoutDoctorTitle(input.name),
      licenseNumber: input.licenseNumber,
      licenseCouncil: input.licenseCouncil,
      specialization: input.specialization,
      experienceYears: input.experienceYears,
      contactPhone: input.phone,
      verificationStatus: VERIFICATION_STATUS.DRAFT,
    });
    return user;
  });
}

// ---------------------------------------------------------------------------------------------
// Email verification
// ---------------------------------------------------------------------------------------------

async function issueActionToken(userId, purpose, ttlMs) {
  // Only the newest token of each purpose stays valid.
  await ActionToken.deleteMany({ user: userId, purpose, usedAt: null });
  const token = generateToken(32);
  await ActionToken.create({ user: userId, purpose, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + ttlMs) });
  return token;
}

async function consumeActionToken(token, purpose) {
  const record = await ActionToken.findOneAndUpdate(
    { tokenHash: hashToken(token), purpose, usedAt: null, expiresAt: { $gt: new Date() } },
    { $set: { usedAt: new Date() } },
  );
  if (!record) throw errors.badRequest('This link is invalid or has expired. Please request a new one.', undefined);
  return record;
}

export async function sendVerificationEmail(user) {
  if (user.emailVerified) return;
  const token = await issueActionToken(user._id, TOKEN_PURPOSES.EMAIL_VERIFICATION, EMAIL_TOKEN_TTL_MS);
  await queueEmail(user.email, verificationEmail({ name: user.name, token }));
}

export async function resendVerification(userId) {
  const user = await User.findById(userId);
  if (!user) throw errors.notFound('Account');
  if (user.emailVerified) throw errors.conflict('Your email address is already verified.', 'ALREADY_VERIFIED');
  await sendVerificationEmail(user);
}

export async function verifyEmail(token) {
  const record = await consumeActionToken(token, TOKEN_PURPOSES.EMAIL_VERIFICATION);
  await User.updateOne({ _id: record.user }, { $set: { emailVerified: true, emailVerifiedAt: new Date() } });
}

// ---------------------------------------------------------------------------------------------
// Login, refresh and logout
// ---------------------------------------------------------------------------------------------

async function createSession(user, meta) {
  const secret = generateToken(32);
  const session = await Session.create({
    user: user._id,
    refreshTokenHash: hashToken(secret),
    userAgent: meta.userAgent?.slice(0, 400),
    ip: meta.ip,
    expiresAt: new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 3600_000),
  });
  return { session, refreshToken: `${session._id}.${secret}` };
}

export async function login({ email, password }, meta) {
  const user = await User.findOne({ email }).select('+passwordHash +failedLoginAttempts +lockUntil');
  if (!user) {
    await bcrypt.compare(password, getDummyHash());
    throw errors.unauthenticated('Incorrect email or password', 'INVALID_CREDENTIALS');
  }
  if (user.lockUntil && user.lockUntil > new Date()) {
    const minutes = Math.ceil((user.lockUntil - Date.now()) / 60_000);
    throw errors.tooManyRequests(`Too many failed attempts. Try again in ${minutes} minute(s) or reset your password.`);
  }
  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) {
    const attempts = (user.failedLoginAttempts ?? 0) + 1;
    const update = attempts >= MAX_FAILED_LOGINS
      ? { $set: { failedLoginAttempts: 0, lockUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) } }
      : { $set: { failedLoginAttempts: attempts } };
    await User.updateOne({ _id: user._id }, update);
    throw errors.unauthenticated('Incorrect email or password', 'INVALID_CREDENTIALS');
  }
  if (user.status !== 'active') {
    throw errors.forbidden('This account is not active. Contact support for help.', 'ACCOUNT_INACTIVE');
  }
  await User.updateOne({ _id: user._id }, { $set: { failedLoginAttempts: 0, lockUntil: null, lastLoginAt: new Date() } });
  const { session, refreshToken } = await createSession(user, meta);
  return { user, accessToken: signAccessToken(user, session._id), refreshToken, refreshExpiresAt: session.expiresAt };
}

function parseRefreshToken(raw) {
  if (typeof raw !== 'string') return null;
  const [sessionId, secret] = raw.split('.');
  if (!sessionId || !secret || !mongoose.isValidObjectId(sessionId)) return null;
  return { sessionId, secret };
}

/**
 * Exchanges a refresh token for a new access token and a new refresh token (rotation).
 * Re-use of an old refresh token outside the grace window revokes the session (likely theft).
 */
export async function refresh(rawToken, meta) {
  const parsed = parseRefreshToken(rawToken);
  if (!parsed) throw errors.unauthenticated('Please sign in again', 'INVALID_REFRESH_TOKEN');

  const session = await Session.findById(parsed.sessionId).select('+refreshTokenHash +previousTokenHash');
  if (!session || session.revokedAt || session.expiresAt < new Date()) {
    throw errors.unauthenticated('Your session has ended. Please sign in again.', 'INVALID_REFRESH_TOKEN');
  }

  const presentedHash = hashToken(parsed.secret);
  if (!safeEqualHex(presentedHash, session.refreshTokenHash)) {
    const recentlyRotated = session.rotatedAt && Date.now() - session.rotatedAt.getTime() < REFRESH_GRACE_MS;
    if (recentlyRotated && safeEqualHex(presentedHash, session.previousTokenHash ?? '')) {
      // Another tab already rotated this token; the browser now holds the new cookie, so retry.
      throw errors.conflict('Session was refreshed by another tab. Retry.', 'REFRESH_TOKEN_ROTATED');
    }
    session.revokedAt = new Date();
    session.revokedReason = 'refresh_token_reuse';
    await session.save();
    throw errors.unauthenticated('Your session has ended. Please sign in again.', 'INVALID_REFRESH_TOKEN');
  }

  const user = await User.findById(session.user).lean();
  if (!user || user.status !== 'active') {
    session.revokedAt = new Date();
    session.revokedReason = 'account_inactive';
    await session.save();
    throw errors.unauthenticated('Your session has ended. Please sign in again.', 'INVALID_REFRESH_TOKEN');
  }

  const newSecret = generateToken(32);
  session.previousTokenHash = session.refreshTokenHash;
  session.refreshTokenHash = hashToken(newSecret);
  session.rotatedAt = new Date();
  session.lastUsedAt = new Date();
  if (meta?.ip) session.ip = meta.ip;
  await session.save();

  return {
    user,
    accessToken: signAccessToken(user, session._id),
    refreshToken: `${session._id}.${newSecret}`,
    refreshExpiresAt: session.expiresAt,
  };
}

export async function logout(rawToken) {
  const parsed = parseRefreshToken(rawToken);
  if (!parsed) return;
  await Session.updateOne({ _id: parsed.sessionId, revokedAt: null }, { $set: { revokedAt: new Date(), revokedReason: 'logout' } });
}

export async function revokeAllSessions(userId, { exceptSessionId, reason = 'logout_all' } = {}) {
  const filter = { user: userId, revokedAt: null };
  if (exceptSessionId) filter._id = { $ne: exceptSessionId };
  await Session.updateMany(filter, { $set: { revokedAt: new Date(), revokedReason: reason } });
}

export async function listSessions(userId, currentSessionId) {
  const sessions = await Session.find({ user: userId, revokedAt: null, expiresAt: { $gt: new Date() } })
    .sort({ lastUsedAt: -1 })
    .lean();
  return sessions.map((s) => ({
    id: String(s._id),
    userAgent: s.userAgent ?? 'Unknown device',
    ip: s.ip ?? null,
    createdAt: s.createdAt,
    lastUsedAt: s.lastUsedAt,
    current: String(s._id) === String(currentSessionId),
  }));
}

export async function revokeSession(userId, sessionId) {
  const result = await Session.updateOne(
    { _id: sessionId, user: userId, revokedAt: null },
    { $set: { revokedAt: new Date(), revokedReason: 'revoked_by_user' } },
  );
  if (!result.matchedCount) throw errors.notFound('Session');
}

// ---------------------------------------------------------------------------------------------
// Passwords
// ---------------------------------------------------------------------------------------------

/** Always succeeds from the caller's point of view, so it cannot be used to discover accounts. */
export async function forgotPassword(email) {
  const user = await User.findOne({ email, status: 'active' });
  if (!user) return;
  const token = await issueActionToken(user._id, TOKEN_PURPOSES.PASSWORD_RESET, RESET_TOKEN_TTL_MS);
  await queueEmail(user.email, passwordResetEmail({ name: user.name, token }));
}

export async function resetPassword(token, newPassword) {
  const record = await consumeActionToken(token, TOKEN_PURPOSES.PASSWORD_RESET);
  const passwordHash = await hashPassword(newPassword);
  await User.updateOne(
    { _id: record.user },
    // Resetting via an emailed link also proves ownership of the email address.
    { $set: { passwordHash, passwordChangedAt: new Date(), failedLoginAttempts: 0, lockUntil: null, emailVerified: true } },
  );
  await revokeAllSessions(record.user, { reason: 'password_reset' });
}

export async function changePassword(userId, currentSessionId, { currentPassword, newPassword }) {
  const user = await User.findById(userId).select('+passwordHash');
  if (!user) throw errors.notFound('Account');
  const ok = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!ok) throw errors.validation([{ path: 'currentPassword', message: 'Current password is incorrect' }]);
  if (currentPassword === newPassword) {
    throw errors.validation([{ path: 'newPassword', message: 'Choose a password different from the current one' }]);
  }
  user.passwordHash = await hashPassword(newPassword);
  user.passwordChangedAt = new Date();
  await user.save();
  // Sign out every other device; this device keeps its session and silently gets a new token.
  await revokeAllSessions(userId, { exceptSessionId: currentSessionId, reason: 'password_changed' });
}
