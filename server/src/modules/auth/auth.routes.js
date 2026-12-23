import { Router } from 'express';
import { validate } from '../../common/middleware/validate.js';
import { authenticate, verifyOrigin } from '../../common/middleware/auth.js';
import { authLimiter, emailLimiter } from '../../common/middleware/rateLimit.js';
import * as controller from './auth.controller.js';
import * as v from './auth.validators.js';

export const authRouter = Router();

authRouter.post('/register', authLimiter, validate({ body: v.registerPatientSchema }), controller.registerPatient);
authRouter.post('/register/doctor', authLimiter, validate({ body: v.registerDoctorSchema }), controller.registerDoctor);
authRouter.post('/login', authLimiter, validate({ body: v.loginSchema }), controller.login);
authRouter.post('/login/mfa', authLimiter, validate({ body: v.mfaLoginSchema }), controller.loginMfa);
authRouter.post('/refresh', verifyOrigin, controller.refresh);
authRouter.post('/logout', verifyOrigin, controller.logout);
authRouter.post('/logout-all', authenticate, controller.logoutAll);
authRouter.post('/verify-email', validate({ body: v.tokenSchema }), controller.verifyEmail);
authRouter.post('/resend-verification', emailLimiter, authenticate, controller.resendVerification);
authRouter.post('/forgot-password', emailLimiter, validate({ body: v.forgotPasswordSchema }), controller.forgotPassword);
authRouter.post('/reset-password', authLimiter, validate({ body: v.resetPasswordSchema }), controller.resetPassword);
authRouter.post('/change-password', authenticate, validate({ body: v.changePasswordSchema }), controller.changePassword);
authRouter.get('/sessions', authenticate, controller.listSessions);
authRouter.get('/mfa', authenticate, controller.mfaStatus);
authRouter.post('/mfa/setup', authLimiter, authenticate, validate({ body: v.mfaSetupSchema }), controller.mfaSetup);
authRouter.post('/mfa/enable', authLimiter, authenticate, validate({ body: v.mfaEnableSchema }), controller.mfaEnable);
authRouter.post('/mfa/disable', authLimiter, authenticate, validate({ body: v.mfaConfirmSchema }), controller.mfaDisable);
authRouter.post('/mfa/recovery-codes', authLimiter, authenticate, validate({ body: v.mfaConfirmSchema }), controller.mfaRecoveryCodes);
authRouter.delete('/sessions/:sessionId', authenticate, validate({ params: v.sessionParamsSchema }), controller.revokeSession);
