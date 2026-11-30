/**
 * One profile per person at each centre. Migration 0053; docs/VAULT_BRIDGE_DESIGN.md §18.
 *
 * `citizen_centre_customers` joins a BharatDoc app account to one of a centre's OWN customers.
 * Under test: the link names a real customer of the named centre (never the app organization);
 * one link per account per centre and per customer row; only the centre's members read it; no
 * client writes it; `centre_profile_for_app_customer` answers only the caller's own centre; and a
 * grant over the app row no longer bookmarks an app customer the centre holds as its own.
 * Fixture names and made-up numbers (99000 test range) only.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupFixture, teardownFixture, type RlsFixture } from './harness';

const APP_ORG = 'b4a7d0c0-a990-4c1e-8d0c-000000000001';
const RUN = Math.random().toString(36).slice(2, 8);
const MOBILE = '9900077791';

let fixture: RlsFixture;
let citizenId: string;
let appCustomerId: string;
let centreCustomerId: string;
let otherCentreCustomerId: string;
const grantIds: string[] = [];

const operatorA = () => fixture.orgA.usersByRole.operator;
const operatorB = () => fixture.orgB.usersByRole.operator;

beforeAll(async () => {
  fixture = await setupFixture();

  const { data: user, error: userError } = await fixture.admin.auth.admin.createUser({
    email: `rls.centre-profile.${RUN}@assistigo-rls-test.test`,
    password: 'AssistigoRlsTest!2026',
    email_confirm: true,
    app_metadata: { principal: 'citizen' },
    user_metadata: { rls_test: true },
  });
  if (userError) throw userError;
  citizenId = user.user.id;

  const { error: accountError } = await fixture.admin.rpc('create_citizen_account', {
    p_citizen_id: citizenId,
    p_display_name: 'Fixture App Person',
    p_locale: 'hi',
    p_cloud_enabled: true,
    p_wrapped_key: 'v1.aXY=.dGFn.Y3Q=',
    p_pin_hmac: 'a'.repeat(64),
    p_platform: 'android',
    p_device_label: null,
    p_terms_version: '2026-11-11',
  });
  if (accountError) throw accountError;

  const insertCustomer = async (organizationId: string, fullName: string) => {
    const { data, error } = await fixture.admin
      .from('customers')
      .insert({ organization_id: organizationId, full_name: fullName, mobile: MOBILE })
      .select('id')
      .single();
    if (error) throw error;
    return data.id as string;
  };
  appCustomerId = await insertCustomer(APP_ORG, 'Fixture App Person');
  centreCustomerId = await insertCustomer(fixture.orgA.id, 'Fixture App Person');
  otherCentreCustomerId = await insertCustomer(fixture.orgB.id, 'Fixture App Person');

  const { error: linkAccountError } = await fixture.admin
    .from('citizen_accounts')
    .update({ customer_id: appCustomerId })
    .eq('id', citizenId);
  if (linkAccountError) throw linkAccountError;
}, 60_000);

afterAll(async () => {
  if (fixture) {
    if (grantIds.length > 0) {
      await fixture.admin.from('customer_access_grants').delete().in('id', grantIds);
    }
    await fixture.admin.from('citizen_centre_customers').delete().eq('citizen_id', citizenId);
    await fixture.admin
      .from('customers')
      .delete()
      .in('id', [appCustomerId, centreCustomerId, otherCentreCustomerId]);
    if (citizenId) await fixture.admin.auth.admin.deleteUser(citizenId);
  }
  await teardownFixture(fixture);
});

describe('citizen_centre_customers', () => {
  it('refuses a link to another centre’s customer or to the app organization', async () => {
    const wrongCentre = await fixture.admin.from('citizen_centre_customers').insert({
      citizen_id: citizenId,
      organization_id: fixture.orgA.id,
      customer_id: otherCentreCustomerId,
    });
    expect(wrongCentre.error?.message).toMatch(/ASSISTIGO_CENTRE_PROFILE_WRONG_CENTRE/);

    const appOrg = await fixture.admin.from('citizen_centre_customers').insert({
      citizen_id: citizenId,
      organization_id: APP_ORG,
      customer_id: appCustomerId,
    });
    expect(appOrg.error?.message).toMatch(/ASSISTIGO_CENTRE_PROFILE_WRONG_CENTRE/);
  });

  it('refuses every client write, even from an owner of the centre', async () => {
    const { error } = await fixture.orgA.usersByRole.owner.client
      .from('citizen_centre_customers')
      .insert({
        citizen_id: citizenId,
        organization_id: fixture.orgA.id,
        customer_id: centreCustomerId,
      });
    expect(error).not.toBeNull();
  });

  it('links once per centre, readable by that centre only', async () => {
    const { error } = await fixture.admin.from('citizen_centre_customers').insert({
      citizen_id: citizenId,
      organization_id: fixture.orgA.id,
      customer_id: centreCustomerId,
    });
    expect(error).toBeNull();

    const duplicate = await fixture.admin.from('citizen_centre_customers').insert({
      citizen_id: citizenId,
      organization_id: fixture.orgA.id,
      customer_id: centreCustomerId,
    });
    expect(duplicate.error?.code).toBe('23505');

    const mine = await operatorA()
      .client.from('citizen_centre_customers')
      .select('customer_id')
      .eq('citizen_id', citizenId);
    expect(mine.data).toEqual([{ customer_id: centreCustomerId }]);

    const theirs = await operatorB()
      .client.from('citizen_centre_customers')
      .select('customer_id')
      .eq('citizen_id', citizenId);
    expect(theirs.data).toEqual([]);
  });

  it('answers the centre profile for the caller’s own centre only', async () => {
    const own = await operatorA().client.rpc('centre_profile_for_app_customer', {
      p_app_customer_id: appCustomerId,
      p_organization_id: fixture.orgA.id,
    });
    expect(own.error).toBeNull();
    expect(own.data).toBe(centreCustomerId);

    const spying = await operatorB().client.rpc('centre_profile_for_app_customer', {
      p_app_customer_id: appCustomerId,
      p_organization_id: fixture.orgA.id,
    });
    expect(spying.data).toBeNull();
  });

  it('a grant over the app row no longer bookmarks it for a centre that holds the person', async () => {
    const now = new Date();
    const grant = (organizationId: string, userId: string) => ({
      customer_id: appCustomerId,
      organization_id: organizationId,
      granted_to_user_id: userId,
      purpose: 'form_filling',
      auth_method: 'app_approval',
      granted_at: now.toISOString(),
      expires_at: new Date(now.getTime() + 60 * 60_000).toISOString(),
    });
    const { data, error } = await fixture.admin
      .from('customer_access_grants')
      .insert([grant(fixture.orgA.id, operatorA().id), grant(fixture.orgB.id, operatorB().id)])
      .select('id');
    if (error) throw error;
    grantIds.push(...(data ?? []).map((row) => row.id as string));

    const { data: links } = await fixture.admin
      .from('customer_roaming_links')
      .select('organization_id')
      .eq('customer_id', appCustomerId);
    const orgs = (links ?? []).map((row) => row.organization_id as string);
    // Org A has its own profile: no bookmark. Org B has none: the usual 0044 bookmark.
    expect(orgs).not.toContain(fixture.orgA.id);
    expect(orgs).toContain(fixture.orgB.id);

    await fixture.admin.from('customer_roaming_links').delete().eq('customer_id', appCustomerId);
  });
});
