import { Router } from 'express';
import { acknowledgeAlert, listAlerts } from '../controllers/alertController.ts';
import { requireAuth } from '../middleware/auth.ts';

const router = Router();

router.use(requireAuth);

router.get('/', listAlerts);
router.patch('/:id/ack', acknowledgeAlert);

export default router;
