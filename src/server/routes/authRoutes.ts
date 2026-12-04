import { Router } from 'express';
import {
  bootstrapAdmin,
  getSetupStatus,
  login,
  me,
  register,
} from '../controllers/authController.ts';
import { requireAuth } from '../middleware/auth.ts';
import { authRateLimiter } from '../middleware/rateLimiter.ts';
import { validateBody } from '../middleware/validate.ts';
import { bootstrapAdminSchema, loginSchema, registerSchema } from '../validators/authValidator.ts';

const router = Router();

router.get('/setup-status', getSetupStatus);
router.post('/bootstrap-admin', authRateLimiter, validateBody(bootstrapAdminSchema), bootstrapAdmin);
router.post('/register', authRateLimiter, validateBody(registerSchema), register);
router.post('/login', authRateLimiter, validateBody(loginSchema), login);
router.get('/me', requireAuth, me);

export default router;
