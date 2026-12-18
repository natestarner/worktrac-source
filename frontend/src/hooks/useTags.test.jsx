import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useTags } from './useTags';
import { listTags } from '../api/tags';

vi.mock('../api/tags', () => ({ listTags: vi.fn() }));

function renderTags() {
  const client = new QueryClient();
  const wrapper = ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return renderHook(() => useTags(), { wrapper });
}

describe('useTags', () => {
  // Duet, 2026-12-18: Settings listed tags as text, "0, 1, 10, 11 ... 2".
  it('orders tags naturally: numbers by value, case ignored', async () => {
    listTags.mockResolvedValue(['10', '2', 'week 10', 'Week 2', '1', 'arms', 'Back'].map((name, id) => ({ id, name })));
    const { result } = renderTags();
    await waitFor(() => expect(result.current.tags).toHaveLength(7));
    expect(result.current.tags.map((t) => t.name)).toEqual(['1', '2', '10', 'arms', 'Back', 'Week 2', 'week 10']);
  });

  it('hands back the same empty list on every render before an answer', () => {
    listTags.mockReturnValue(new Promise(() => {}));
    const { result, rerender } = renderTags();
    const first = result.current.tags;
    rerender();
    expect(result.current.tags).toBe(first);
    expect(first).toEqual([]);
  });
});
