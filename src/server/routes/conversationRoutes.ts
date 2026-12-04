import { Router } from 'express';
import {
  createConversation,
  deleteConversation,
  generateSample,
  getConversation,
  listConversations,
} from '../controllers/conversationController.ts';
import { requireAuth, requireRole } from '../middleware/auth.ts';
import { validateBody, validateQuery } from '../middleware/validate.ts';
import {
  createConversationSchema,
  generateSampleSchema,
  listConversationsQuerySchema,
} from '../validators/conversationValidator.ts';

const router = Router();

router.use(requireAuth);

router.get('/', validateQuery(listConversationsQuerySchema), listConversations);
router.post('/', validateBody(createConversationSchema), createConversation);
router.post('/generate-sample', validateBody(generateSampleSchema), generateSample);
router.get('/:id', getConversation);
router.delete('/:id', requireRole('admin'), deleteConversation);

export default router;
