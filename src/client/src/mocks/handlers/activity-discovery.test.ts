import { beforeEach, describe, expect, it } from 'vitest';
import { readRegistrationDb, resetRegistrationDb, updateRegistrationDb } from '@/mocks/db/registration-store';
import { resetActivityDiscoveryFollows } from '@/mocks/handlers/activity-discovery';
import { api, isApiError } from '@/libs/api-client';
import { signInAs } from '../../../tests/test-utils';

const STUDENT = 'student1@example.invalid';
const MANAGER = 'manager1@example.invalid';
const ADMIN = 'admin@example.invalid';

beforeEach(() => {
  resetRegistrationDb();
  resetActivityDiscoveryFollows();
});

describe('MSW activity-discovery handlers', () => {
  it('enforces authentication and role permissions on catalog, followed list, and follow writes', async () => {
    await expect(api.get('/activities')).rejects.toMatchObject({ status: 401 });

    signInAs(ADMIN);
    await expect(api.get('/activities')).rejects.toMatchObject({ status: 403 });

    signInAs(MANAGER);
    const managerCatalog = await api.get<{ payload: { data: { items: { isFollowed: boolean | null }[] } } }>('/activities');
    expect(managerCatalog.payload.data.items.every((item) => item.isFollowed === null)).toBe(true);
    await expect(api.get('/activities/me/followed')).rejects.toMatchObject({ status: 403 });
    await expect(api.post('/activities/ACT-M01/follow')).rejects.toMatchObject({ status: 403 });
    await expect(api.delete('/activities/ACT-M01/follow')).rejects.toMatchObject({ status: 403 });
  });

  it('filters catalog results and rejects invalid query parameters with 400 field errors', async () => {
    signInAs(STUDENT);
    const activity = readRegistrationDb().activities.find((a) => a.id === 'ACT-M01')!;
    const date = activity.sessions[0]!.startsAt.slice(0, 10);

    const match = await api.get<{ payload: { data: { items: { id: string }[] } } }>(
      `/activities?q=Cleanup&location=Linh%20Trung&topic=a&scoreCriterionId=99&registrationStatus=open&facultyId=120&date=${date}`,
    );
    expect(match.payload.data.items.map((a) => a.id)).toEqual(['ACT-M01']);

    for (const [badQuery, expectedField] of [
      ['topic=invalid', 'topic'],
      ['registrationStatus=draft', 'registrationStatus'],
      ['facultyId=unknown-faculty', 'facultyId'],
      ['scoreCriterionId=12', 'scoreCriterionId'],
      ['date=not-a-date', 'date'],
      ['page=0', 'page'],
      ['limit=51', 'limit'],
    ] as const) {
      let caught: unknown;
      try {
        await api.get(`/activities?${badQuery}`);
      } catch (err) {
        caught = err;
      }
      expect(isApiError(caught)).toBe(true);
      if (isApiError(caught)) {
        expect(caught.status).toBe(400);
        expect(caught.fieldErrors[expectedField]).toBeTruthy();
      }
    }
  });

  it('paginates catalog results with accurate hasMore metadata', async () => {
    signInAs(STUDENT);
    const page1 = await api.get<{ payload: { data: { items: unknown[]; pagination: { page: number; limit: number; hasMore: boolean } } } }>(
      '/activities?page=1&limit=5',
    );
    expect(page1.payload.data.items).toHaveLength(5);
    expect(page1.payload.data.pagination).toEqual({ page: 1, limit: 5, hasMore: true });

    const page4 = await api.get<{ payload: { data: { items: unknown[]; pagination: { hasMore: boolean } } } }>(
      '/activities?page=50&limit=5',
    );
    expect(page4.payload.data.items).toHaveLength(0);
    expect(page4.payload.data.pagination.hasMore).toBe(false);
  });

  it('supports idempotent follow/unfollow and rejects closed, draft, or unknown activities', async () => {
    signInAs(STUDENT);
    await api.post('/activities/ACT-M01/follow');
    await api.post('/activities/ACT-M01/follow');

    const followed = await api.get<{ payload: { data: { id: string }[] } }>('/activities/me/followed');
    expect(followed.payload.data.map((a) => a.id)).toEqual(['ACT-M01']);

    await api.delete('/activities/ACT-M01/follow');
    const afterUnfollow = await api.get<{ payload: { data: { id: string }[] } }>('/activities/me/followed');
    expect(afterUnfollow.payload.data).toEqual([]);

    await expect(api.post('/activities/ACT-M09/follow')).rejects.toMatchObject({ status: 409 });

    updateRegistrationDb((db) => {
      db.activities.find((a) => a.id === 'ACT-M01')!.status = 'draft';
    });
    await expect(api.post('/activities/ACT-M01/follow')).rejects.toMatchObject({ status: 404 });
    await expect(api.post('/activities/NOPE/follow')).rejects.toMatchObject({ status: 404 });
  });
});
