import { describe, expect, it } from 'vitest';
import { BUILT_IN_SCHEMES, citizenFeedSchemeSchema } from '@assistigo/core';
import type { CatalogRow } from '../schemes/service';
import type { AssistigoSupabaseClient } from '../supabase/server';
import { citizenFeedFromRows, loadCitizenSchemeFeed } from './schemes';

const base = BUILT_IN_SCHEMES[0]!;

function row(overrides: Partial<CatalogRow> = {}): CatalogRow {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    organization_id: null,
    slug: base.slug,
    category: base.category,
    title: base.title,
    short_description: base.shortDescription,
    benefits_summary: base.benefitsSummary,
    benefit_highlight: base.benefitHighlight,
    portal_name: base.portalName,
    portal_url: base.portalUrl,
    adapter_slug: null,
    official_notification_url: base.officialNotificationUrl,
    application_start_date: '2026-11-01',
    application_end_date: '2026-12-15',
    is_always_open: false,
    exam_date: null,
    estimated_operator_fee: 150,
    eligibility: base.eligibility,
    pitch_template: base.pitchTemplate,
    upcoming_pitch_template: base.upcomingPitchTemplate,
    is_published: true,
    logo_path: null,
    banner_path: null,
    illustration_path: null,
    ...overrides,
  } as CatalogRow;
}

describe('citizenFeedFromRows', () => {
  it('carries the published window of a platform row', () => {
    const [entry] = citizenFeedFromRows([row()]);
    expect(entry?.schedule.applicationEndDate).toBe('2026-12-15');
    expect(citizenFeedSchemeSchema.safeParse(entry).success).toBe(true);
  });

  it("never carries a centre's own row, or a draft", () => {
    expect(
      citizenFeedFromRows([
        row({ organization_id: '00000000-0000-4000-8000-00000000000a' }),
        row({ is_published: false }),
      ]),
    ).toEqual([]);
  });

  it('leaves out the counter script, the centre fee and database ids', () => {
    const [entry] = citizenFeedFromRows([row()]);
    expect(Object.keys(entry!).sort()).toEqual(
      [
        'benefitHighlight',
        'benefitsSummary',
        'category',
        'eligibility',
        'officialNotificationUrl',
        'portalName',
        'portalUrl',
        'schedule',
        'shortDescription',
        'slug',
        'title',
      ].sort(),
    );
  });

  it('drops a row with a link that is not https, or a rule that does not validate', () => {
    expect(
      citizenFeedFromRows([
        row({ portal_url: 'http://example.gov.in' }),
        row({ official_notification_url: 'javascript:alert(1)' }),
        row({ eligibility: { minAge: 'eighteen' } as never }),
      ]),
    ).toEqual([]);
  });
});

describe('loadCitizenSchemeFeed', () => {
  function client(result: { data: unknown; error: unknown }) {
    const calls: unknown[][] = [];
    const builder: Record<string, unknown> = {};
    for (const name of ['select', 'is', 'eq', 'order']) {
      builder[name] = (...args: unknown[]) => {
        calls.push([name, ...args]);
        return builder;
      };
    }
    builder.limit = async () => result;
    return {
      calls,
      admin: { from: () => builder } as unknown as AssistigoSupabaseClient,
    };
  }

  it('asks only for published platform rows', async () => {
    const { admin, calls } = client({ data: [row()], error: null });
    expect(await loadCitizenSchemeFeed(admin)).toHaveLength(1);
    expect(calls).toContainEqual(['is', 'organization_id', null]);
    expect(calls).toContainEqual(['eq', 'is_published', true]);
  });

  it('fails rather than answering with an empty feed', async () => {
    const { admin } = client({ data: null, error: { code: '57014' } });
    await expect(loadCitizenSchemeFeed(admin)).rejects.toBeTruthy();
  });
});
