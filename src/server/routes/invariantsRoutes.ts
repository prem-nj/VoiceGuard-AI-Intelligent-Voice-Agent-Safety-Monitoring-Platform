import { Router } from 'express';
import { getLatestInvariantRun, verifyAllInvariants } from '../controllers/invariantsController.ts';
import { requireAuth } from '../middleware/auth.ts';

const router = Router();

router.use(requireAuth);

router.get('/latest', getLatestInvariantRun);
router.post('/verify', verifyAllInvariants);

export default router;
