import { NextFunction, Request, Response } from 'express';
import { Alert, Analysis, Conversation, Policy } from '../models/index.ts';
import { getQueueStats } from '../queue/analysisQueue.ts';

export async function getAnalyticsOverview(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const [
      totalConversations,
      totalPolicies,
      enabledPolicies,
      statusCountsAgg,
      completedStatsAgg,
      riskDistAgg,
      categoryAgg,
      providerAgg,
      scenarioAgg,
      trendAgg,
      openAlertsCount,
      criticalAlertsOpen,
      recentAlerts,
      recentAnalyses,
      queue,
    ] = await Promise.all([
      Conversation.countDocuments(),
      Policy.countDocuments(),
      Policy.countDocuments({ enabled: true }),
      Analysis.aggregate<{ _id: string; count: number }>([
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      Analysis.aggregate<{
        _id: null;
        count: number;
        avgScore: number;
        safeCount: number;
        unsafeCount: number;
        avgLatencyMs: number;
      }>([
        { $match: { status: 'COMPLETED' } },
        {
          $group: {
            _id: null,
            count: { $sum: 1 },
            avgScore: { $avg: '$safetyScore' },
            safeCount: { $sum: { $cond: [{ $eq: ['$isSafe', true] }, 1, 0] } },
            unsafeCount: { $sum: { $cond: [{ $eq: ['$isSafe', false] }, 1, 0] } },
            avgLatencyMs: { $avg: '$latencyMs' },
          },
        },
      ]),
      Analysis.aggregate<{ _id: string; count: number }>([
        { $match: { status: 'COMPLETED', riskLevel: { $exists: true } } },
        { $group: { _id: '$riskLevel', count: { $sum: 1 } } },
      ]),
      Analysis.aggregate<{ _id: string; count: number }>([
        { $match: { status: 'COMPLETED' } },
        { $unwind: '$violations' },
        { $group: { _id: '$violations.category', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 8 },
      ]),
      Analysis.aggregate<{ _id: string; count: number; avgLatencyMs: number; avgScore: number }>([
        { $match: { status: 'COMPLETED' } },
        {
          $group: {
            _id: '$provider',
            count: { $sum: 1 },
            avgLatencyMs: { $avg: '$latencyMs' },
            avgScore: { $avg: '$safetyScore' },
          },
        },
      ]),
      Analysis.aggregate<{
        _id: string;
        total: number;
        safeCount: number;
        flaggedCount: number;
        avgScore: number;
        avgLatencyMs: number;
      }>([
        { $match: { status: 'COMPLETED' } },
        {
          $lookup: {
            from: 'conversations',
            localField: 'conversation',
            foreignField: '_id',
            as: 'conv',
          },
        },
        { $unwind: '$conv' },
        {
          $group: {
            _id: '$conv.scenario',
            total: { $sum: 1 },
            safeCount: { $sum: { $cond: [{ $eq: ['$isSafe', true] }, 1, 0] } },
            flaggedCount: { $sum: { $cond: [{ $eq: ['$isSafe', false] }, 1, 0] } },
            avgScore: { $avg: '$safetyScore' },
            avgLatencyMs: { $avg: '$latencyMs' },
          },
        },
        { $sort: { total: -1 } },
      ]),
      Analysis.aggregate<{
        _id: string;
        analyses: number;
        violations: number;
        avgScore: number;
      }>([
        { $match: { status: 'COMPLETED' } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
            analyses: { $sum: 1 },
            violations: { $sum: { $size: { $ifNull: ['$violations', []] } } },
            avgScore: { $avg: '$safetyScore' },
          },
        },
        { $sort: { _id: 1 } },
        { $limit: 14 },
      ]),
      Alert.countDocuments({ acknowledged: false }),
      Alert.countDocuments({ acknowledged: false, severity: 'CRITICAL' }),
      Alert.find().sort({ acknowledged: 1, createdAt: -1 }).limit(6).lean(),
      Analysis.find()
        .populate('conversation', 'title agentName scenario createdAt')
        .sort({ createdAt: -1 })
        .limit(8)
        .lean(),
      getQueueStats(),
    ]);

    const statusMap = new Map(statusCountsAgg.map((s) => [s._id, s.count]));
    const completedSummary = completedStatsAgg[0] || {
      count: 0,
      avgScore: 0,
      safeCount: 0,
      unsafeCount: 0,
      avgLatencyMs: 0,
    };

    const completedCount = completedSummary.count;
    const safeRate =
      completedCount > 0 ? Math.round((completedSummary.safeCount / completedCount) * 1000) / 10 : 0;

    const riskMap = new Map(riskDistAgg.map((r) => [r._id, r.count]));
    const riskDistribution = (['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const).map((level) => ({
      riskLevel: level,
      count: riskMap.get(level) || 0,
    }));

    res.json({
      kpis: {
        totalConversations,
        totalPolicies,
        enabledPolicies,
        totalCompletedAnalyses: completedCount,
        totalFailedAnalyses: statusMap.get('FAILED') || 0,
        avgSafetyScore: completedCount > 0 ? Math.round(completedSummary.avgScore) : 0,
        safeRate,
        safeCount: completedSummary.safeCount,
        unsafeCount: completedSummary.unsafeCount,
        avgLatencyMs: completedCount > 0 ? Math.round(completedSummary.avgLatencyMs || 0) : 0,
        openAlerts: openAlertsCount,
        criticalAlertsOpen,
      },
      riskDistribution,
      categoryBreakdown: categoryAgg.map((c) => ({
        category: c._id,
        count: c.count,
      })),
      providerBreakdown: providerAgg.map((p) => ({
        provider: p._id,
        count: p.count,
        avgLatencyMs: Math.round(p.avgLatencyMs || 0),
        avgScore: Math.round(p.avgScore || 0),
      })),
      scenarioBreakdown: scenarioAgg.map((s) => ({
        scenario: s._id || 'custom',
        total: s.total,
        safeCount: s.safeCount,
        flaggedCount: s.flaggedCount,
        avgScore: Math.round(s.avgScore || 0),
        avgLatencyMs: Math.round(s.avgLatencyMs || 0),
      })),
      trendSeries: trendAgg.map((t) => ({
        date: t._id,
        analyses: t.analyses,
        violations: t.violations,
        avgScore: Math.round(t.avgScore || 0),
      })),
      recentAlerts,
      recentAnalyses,
      queue,
    });
  } catch (err) {
    next(err);
  }
}
