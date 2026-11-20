import { describe, expect, it } from 'vitest';
import type { ProcessInfo } from '../api/types';
import { cpuTone, filterProcesses, processTotals, sortProcesses } from './processes';

const rows: ProcessInfo[] = [
  { pid: 3, processName: 'chrome.exe', memoryMb: 420, cpuPercent: 12, windowTitle: 'Google Chrome' },
  { pid: 1, processName: 'miner.exe', memoryMb: 8, cpuPercent: 55 },
  { pid: 2, processName: 'Code.exe', memoryMb: 250, cpuPercent: null, windowTitle: 'main.py' },
];

describe('Task Manager từ xa (v1.7)', () => {
  it('sortProcesses', () => {
    expect(sortProcesses(rows, 'memory').map((r) => r.pid)).toEqual([3, 2, 1]);
    expect(sortProcesses(rows, 'cpu').map((r) => r.pid)).toEqual([1, 3, 2]); // CPU thiếu xếp cuối
    expect(sortProcesses(rows, 'name').map((r) => r.processName)).toEqual(['chrome.exe', 'Code.exe', 'miner.exe']);
  });
  it('filterProcesses theo tên / cửa sổ / PID', () => {
    expect(filterProcesses(rows, 'main').map((r) => r.pid)).toEqual([2]);
    expect(filterProcesses(rows, 'MINER').map((r) => r.pid)).toEqual([1]);
    expect(filterProcesses(rows, '3').map((r) => r.pid)).toEqual([3]);
    expect(filterProcesses(rows, ' ')).toHaveLength(3);
  });
  it('processTotals / cpuTone', () => {
    expect(processTotals(rows)).toEqual({ memoryMb: 678, cpuPercent: 67, hasCpu: true });
    expect(processTotals([{ pid: 1, processName: 'a', memoryMb: 1 }]).hasCpu).toBe(false);
    expect([cpuTone(null), cpuTone(5), cpuTone(20), cpuTone(60)]).toEqual(['muted', 'ok', 'warn', 'crit']);
  });
});
