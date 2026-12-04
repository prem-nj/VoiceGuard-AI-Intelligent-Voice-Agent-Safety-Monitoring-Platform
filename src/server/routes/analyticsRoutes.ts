import { Router } from 'express';
import { getAnalyticsOverview } from '../controllers/analyticsController.ts';
import { requireAuth } from '../middleware/auth.ts';

const router = Router();

router.use(requireAuth);
router.get('/overview', getAnalyticsOverview);

export default router;
