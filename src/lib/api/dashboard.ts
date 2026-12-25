/**
 * Dashboard API
 */

import { apiClient, type ReadOptions } from './client';
import { API_ENDPOINTS } from '@/lib/constants/api';
import type { DashboardData } from '@/lib/types';

export const dashboardAPI = {
  /**
   * GET /api/v1/dashboard
   * Returns comprehensive dashboard data
   */
  getOverview: (options?: ReadOptions): Promise<DashboardData> => {
    return apiClient.get<DashboardData>(API_ENDPOINTS.DASHBOARD, undefined, options);
  },
};
