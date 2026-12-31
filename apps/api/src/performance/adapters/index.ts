import type { PerformanceAdapter, PerformanceTool } from './adapter.types';
import { K6PerformanceAdapter } from './k6.adapter';
import { LocustPerformanceAdapter } from './locust.adapter';

export * from './adapter.types';
export * from './k6.adapter';
export * from './locust.adapter';

const ADAPTERS: Record<PerformanceTool, PerformanceAdapter> = {
  k6: new K6PerformanceAdapter(),
  locust: new LocustPerformanceAdapter(),
};

export function getPerformanceAdapter(tool: PerformanceTool): PerformanceAdapter {
  return ADAPTERS[tool];
}
