/**
 * Two-factor sign-in with an authenticator app: setup, turning it on and off, recovery codes,
 * checking a second factor, and an administrator reset for people who lost both their phone and
 * their recovery codes. The sign-in step itself is in auth.service.js (completeMfaLogin).
 */
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { AppError, errors } from '../../common/errors.js';
import { hashToken } from '../../common/utils/crypto.js';
import { User } from '../users/user.model.js';
import { queueEmail } from '../notifications/email.service.js';
import { securityEmail } from '../notifications/email.templates.js';
import { decryptSecret, encryptSecret, mfaConfigured } from './mfaCrypto.js';
import { generateSecret, otpauthUri, verifyCode } from './totp.js';

export const RECOVERY_CODE_COUNT = 10;
const SETUP_TTL_MS = 15 * 60_000;
const MFA_FIELDS = '+mfaSecret +mfaPendingSecret +mfaPendingAt +mfaLastStep +mfaRecoveryCodes';

const notConfigured = () =>
  new AppError(503, 'MFA_NOT_CONFIGURED', 'Two-factor sign-in is not available on this server yet. The operator must set MFA_ENCRYPTION_KEY.');

/** XXXXX-XXXXX from an alphabet without look-alike characters: about 50 random bits each. */
function newRecoveryCode() {
  const alphabet = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  const bytes = crypto.randomBytes(10);
  const chars = [...bytes].map((b) => alphabet[b % alphabet.length]).join('');
  return `${chars.slice(0, 5)}-${chars.slice(5)}`;
}

const normaliseRecoveryCode = (code) => String(code ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');
const hashRecoveryCode = (code) => hashToken(`recovery:${normaliseRecoveryCode(code)}`);

function newRecoveryCodes() {
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, newRecoveryCode);
  return { codes, hashes: codes.map(hashRecoveryCode) };
}

async function notify(user, heading, paragraphs) {
  try {
    await queueEmail(user.email, securityEmail({ name: user.name, heading, paragraphs }));
  } catch (err) {
    logger.error({ err, userId: String(user._id) }, 'Could not queue security email');
  }
}

async function checkPassword(userId, password) {
  const user = await User.findById(userId).select(`+passwordHash ${MFA_FIELDS}`);
  if (!user) throw errors.notFound('Account');
  if (!(await bcrypt.compare(String(password ?? ''), user.passwordHash))) {
    throw errors.validation([{ path: 'password', message: 'Password is incorrect' }]);
  }
  return user;
}

export async function status(userId) {
  const user = await User.findById(userId).select('+mfaRecoveryCodes mfaEnabled mfaEnabledAt');
  if (!user) throw errors.notFound('Account');
  return {
    enabled: Boolean(user.mfaEnabled),
    enabledAt: user.mfaEnabledAt ?? null,
    recoveryCodesLeft: user.mfaEnabled ? (user.mfaRecoveryCodes?.length ?? 0) : 0,
    available: mfaConfigured(),
  };
}

/**
 * Checks a second factor for a user with two-factor sign-in on: a 6-digit code from the app (each
 * code works once) or one of the recovery codes (removed when used). Returns null when it is wrong.
 */
export async function verifySecondFactor(userId, { code, recoveryCode }) {
  if (recoveryCode) {
    const hash = hashRecoveryCode(recoveryCode);
    const res = await User.updateOne({ _id: userId, mfaEnabled: true, mfaRecoveryCodes: hash }, { $pull: { mfaRecoveryCodes: hash } });
    if (res.modifiedCount !== 1) return null;
    const user = await User.findById(userId).select('+mfaRecoveryCodes');
    return { method: 'recovery', recoveryCodesLeft: user.mfaRecoveryCodes?.length ?? 0 };
  }
  if (!code) return null;
  if (!mfaConfigured()) throw notConfigured();
  const user = await User.findById(userId).select('+mfaSecret');
  if (!user?.mfaEnabled || !user.mfaSecret) return null;
  const step = verifyCode(decryptSecret(user.mfaSecret), code);
  if (step === null) return null;
  // Each code is accepted once: refuse a step at or before the last one used.
  const res = await User.updateOne(
    { _id: userId, $or: [{ mfaLastStep: null }, { mfaLastStep: { $lt: step } }] },
    { $set: { mfaLastStep: step } },
  );
  return res.modifiedCount === 1 ? { method: 'code' } : null;
}

export async function startSetup(userId, { password }) {
  const user = await checkPassword(userId, password);
  if (user.mfaEnabled) throw errors.conflict('Two-factor sign-in is already on.', 'MFA_ALREADY_ENABLED');
  if (!mfaConfigured()) throw notConfigured();
  const secret = generateSecret();
  await User.updateOne({ _id: userId }, { $set: { mfaPendingSecret: encryptSecret(secret), mfaPendingAt: new Date() } });
  return { secret, otpauthUri: otpauthUri({ issuer: env.APP_NAME, account: user.email, secret }) };
}

export async function enable(userId, currentSessionId, { code }, { revokeOtherSessions }) {
  if (!mfaConfigured()) throw notConfigured();
  const user = await User.findById(userId).select(MFA_FIELDS);
  if (!user) throw errors.notFound('Account');
  if (user.mfaEnabled) throw errors.conflict('Two-factor sign-in is already on.', 'MFA_ALREADY_ENABLED');
  if (!user.mfaPendingSecret || !user.mfaPendingAt || Date.now() - user.mfaPendingAt.getTime() > SETUP_TTL_MS) {
    throw errors.invalidState('The setup has expired. Start again.');
  }
  const step = verifyCode(decryptSecret(user.mfaPendingSecret), code);
  if (step === null) {
    throw errors.validation([{ path: 'code', message: 'That code is not right. Check that the time on your phone is set automatically, then try the newest code.' }]);
  }
  const { codes, hashes } = newRecoveryCodes();
  const res = await User.updateOne(
    { _id: userId, mfaEnabled: { $ne: true }, mfaPendingSecret: user.mfaPendingSecret },
    {
      $set: { mfaEnabled: true, mfaEnabledAt: new Date(), mfaSecret: user.mfaPendingSecret, mfaLastStep: step, mfaRecoveryCodes: hashes },
      $unset: { mfaPendingSecret: '', mfaPendingAt: '' },
    },
  );
  if (res.modifiedCount !== 1) throw errors.invalidState('The setup changed in another window. Start again.');
  // Anyone signed in elsewhere signed in without the second factor: sign them out.
  await revokeOtherSessions(userId, { exceptSessionId: currentSessionId, reason: 'mfa_enabled' });
  await notify(user, 'Two-factor sign-in is on', [
    'Signing in to your account now needs a code from your authenticator app as well as your password. Other devices were signed out.',
    'If you did not do this, reset your password at once and contact support.',
  ]);
  return { recoveryCodes: codes };
}

async function requireSecondFactor(userId, body) {
  const ok = await verifySecondFactor(userId, body);
  if (!ok) {
    const path = body.recoveryCode ? 'recoveryCode' : 'code';
    throw errors.validation([{ path, message: path === 'code' ? 'That code is not right' : 'That recovery code is not right or was already used' }]);
  }
  return ok;
}

export async function disable(userId, body) {
  const user = await checkPassword(userId, body.password);
  if (!user.mfaEnabled) throw errors.invalidState('Two-factor sign-in is already off.');
  await requireSecondFactor(userId, body);
  await User.updateOne({ _id: userId }, { $set: { mfaEnabled: false }, $unset: { mfaEnabledAt: '', mfaSecret: '', mfaLastStep: '', mfaRecoveryCodes: '', mfaPendingSecret: '', mfaPendingAt: '' } });
  await notify(user, 'Two-factor sign-in is off', [
    'Signing in to your account now needs only your password.',
    'If you did not do this, reset your password at once and contact support.',
  ]);
}

export async function regenerateRecoveryCodes(userId, body) {
  const user = await checkPassword(userId, body.password);
  if (!user.mfaEnabled) throw errors.invalidState('Two-factor sign-in is off.');
  await requireSecondFactor(userId, body);
  const { codes, hashes } = newRecoveryCodes();
  await User.updateOne({ _id: userId }, { $set: { mfaRecoveryCodes: hashes } });
  await notify(user, 'New recovery codes', ['New two-factor recovery codes were created for your account. The old ones no longer work.']);
  return { recoveryCodes: codes };
}

/**
 * Administrator reset, for someone who lost their phone and their recovery codes. The person's
 * identity must be checked outside the platform first (see docs/security.md); the reset is audited
 * by the caller and the person is told by email.
 */
export async function adminReset(targetUserId) {
  const user = await User.findById(targetUserId);
  if (!user) throw errors.notFound('User');
  if (!user.mfaEnabled) throw errors.invalidState('Two-factor sign-in is not on for this account.');
  await User.updateOne({ _id: user._id }, { $set: { mfaEnabled: false }, $unset: { mfaEnabledAt: '', mfaSecret: '', mfaLastStep: '', mfaRecoveryCodes: '', mfaPendingSecret: '', mfaPendingAt: '' } });
  await notify(user, 'Two-factor sign-in was reset', [
    'An administrator turned off two-factor sign-in for your account, after you asked for help. Signing in now needs only your password. You can turn it on again in Account settings.',
    'If you did not ask for this, reset your password at once and contact support.',
  ]);
  return { id: String(user._id), mfaEnabled: false };
}
