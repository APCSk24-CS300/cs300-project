import { describe, expect, it, vi } from 'vitest';
import { api } from '@/libs/api-client';
import { DISCOVERY_PAGE_SIZE, listActivities, setActivityFollow } from './service';
import type { DiscoveryCatalog, DiscoverySummary } from './types';

function summary(id: string): DiscoverySummary {
  return {
    id,
    title: `Activity ${id}`,
    category: 'Volunteer',
    organization: 'Youth Union',
    startsAt: '2026-12-10T02:00:00.000Z',
    endsAt: '2026-12-10T05:00:00.000Z',
    location: 'Campus',
    sessionCount: 1,
    capacity: 20,
    confirmedCount: 5,
    availableSeats: 15,
    waitlistEnabled: false,
    waitlistCount: 0,
    registrationOpensAt: '2026-12-01T00:00:00.000Z',
    registrationClosesAt: '2026-12-09T00:00:00.000Z',
    registrationState: 'open',
    myRegistration: null,
    isFollowed: false,
    activityStatus: 'published',
    semester: { id: 1, name: '2026-2027/1' },
    topic: 'a',
    score: null,
  };
}

describe('activity-discovery service', () => {
  it.each([
    { topic: ['a'], encoded: 'a' },
    { topic: ['a', 'b'], encoded: 'a%2Cb' },
  ] as const)('serializes topic $encoded with paging and forwards AbortSignal', async ({ topic, encoded }) => {
    const controller = new AbortController();
    const getSpy = vi.spyOn(api, 'get').mockResolvedValue({
      success: true,
      statusCode: 200,
      payload: {
        message: 'ok',
        data: {
          items: [summary('ACT-1')],
          filters: { q: 'clean', topic: [...topic] },
          pagination: { page: 2, limit: DISCOVERY_PAGE_SIZE, hasMore: true },
        } satisfies DiscoveryCatalog,
      },
    });

    const page = await listActivities(
      { q: 'clean', category: 'Community Service', termId: '7', facultyId: undefined, topic: [...topic], location: '' },
      controller.signal,
      2,
    );

    expect(getSpy).toHaveBeenCalledTimes(1);
    const [url, options] = getSpy.mock.calls[0]!;
    expect(url).toBe(`/activities?q=clean&category=Community+Service&termId=7&topic=${encoded}&page=2&limit=${DISCOVERY_PAGE_SIZE}`);
    expect(options).toEqual({ signal: controller.signal });
    expect(page).toEqual({ items: [summary('ACT-1')], hasMore: true });
  });

  it('defaults hasMore to false when pagination metadata is omitted', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({
      success: true,
      statusCode: 200,
      payload: { message: 'ok', data: { items: [], filters: {} } },
    });

    const page = await listActivities({});
    expect(page).toEqual({ items: [], hasMore: false });
  });

  it('URL-encodes activityId and invokes POST/DELETE for follow and unfollow', async () => {
    const postSpy = vi.spyOn(api, 'post').mockResolvedValue({
      success: true,
      statusCode: 200,
      payload: { message: 'ok', data: { activityId: 'ACT/1', isFollowed: true } },
    });
    const deleteSpy = vi.spyOn(api, 'delete').mockResolvedValue({
      success: true,
      statusCode: 200,
      payload: { message: 'ok', data: { activityId: 'ACT/1', isFollowed: false } },
    });

    await setActivityFollow('ACT/1', true);
    expect(postSpy).toHaveBeenCalledWith('/activities/ACT%2F1/follow');

    await setActivityFollow('ACT/1', false);
    expect(deleteSpy).toHaveBeenCalledWith('/activities/ACT%2F1/follow');
  });
});
