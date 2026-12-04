import { Router } from 'express';
import { getMonitoringStream, simulateMonitoringTick, simulateTickBodySchema } from '../controllers/monitoringController.ts';
import { requireAuth } from '../middleware/auth.ts';
import { validateBody } from '../middleware/validate.ts';

const router = Router();

router.use(requireAuth);

router.get('/stream', getMonitoringStream);
router.post('/simulate-tick', validateBody(simulateTickBodySchema), simulateMonitoringTick);

export default router;
