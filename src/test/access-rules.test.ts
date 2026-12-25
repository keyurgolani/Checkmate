/**
 * Collection access rules, checked against a real PocketBase server.
 *
 * Every case talks to the REST API directly, because the rules are the last
 * line of defence no matter what the application code checks first.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import PocketBase, { type RecordModel } from 'pocketbase';
import { createTestClient, testDataFactory } from './pocketbase-helpers';

type Role = 'owner' | 'admin' | 'editor' | 'viewer' | 'pending' | 'outsider' | 'anonymous';
const ROLES: Role[] = ['owner', 'admin', 'editor', 'viewer', 'pending', 'outsider', 'anonymous'];
const SIGNED_IN = ROLES.filter((role) => role !== 'anonymous');

const clients = {} as Record<Role, PocketBase>;
const ids = {} as Record<Role, string>;
let superuser: PocketBase;

async function signUp(): Promise<PocketBase> {
  const pb = createTestClient();
  pb.autoCancellation(false);
  const email = testDataFactory.email();
  const password = testDataFactory.password();
  await superuser.collection('users').create({
    email, password, passwordConfirm: password, displayName: 'Someone', preferences: { theme: 'dark' },
  });
  await pb.collection('users').authWithPassword(email, password);
  return pb;
}

/** true when the call is allowed, false when PocketBase refuses it. */
async function allowed(call: Promise<unknown>): Promise<boolean> {
  try {
    await call;
    return true;
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status && [400, 401, 403, 404].includes(status)) return false;
    throw error;
  }
}

async function whoCan(call: (pb: PocketBase, role: Role) => Promise<unknown>, roles = ROLES): Promise<Role[]> {
  const result: Role[] = [];
  for (const role of roles) {
    if (await allowed(call(clients[role], role))) result.push(role);
  }
  return result;
}

const itemData = (blueprint: string) => ({ blueprint, path: '1', itemType: 'task', content: 'Step', position: 1 });
const instanceItemData = (instance: string) => ({ instance, path: '1', content: 'Step', position: 1 });

async function makeBlueprint(visibility: string) {
  const workspace = await superuser.collection('workspaces').create({ owner: ids.owner, name: 'Team' });
  const blueprint = await superuser.collection('blueprints').create({
    owner: ids.owner, workspace: workspace.id, title: 'Runbook', visibility,
  });
  const item = await superuser.collection('items').create(itemData(blueprint.id));
  const collaborators = {} as Record<Role, RecordModel>;
  for (const role of ['admin', 'editor', 'viewer', 'pending'] as const) {
    collaborators[role] = await superuser.collection('collaborators').create({
      blueprint: blueprint.id,
      user: ids[role],
      permissionLevel: role === 'pending' ? 'admin' : role,
      invitedAt: new Date().toISOString(),
      acceptedAt: role === 'pending' ? '' : new Date().toISOString(),
    });
  }
  return { workspace, blueprint, item, collaborators };
}

let shared: Awaited<ReturnType<typeof makeBlueprint>>;
let secret: Awaited<ReturnType<typeof makeBlueprint>>;
let open: Awaited<ReturnType<typeof makeBlueprint>>;
/** A blueprint and workspace that belong to the outsider. */
let foreign: { workspace: RecordModel; blueprint: RecordModel };

beforeAll(async () => {
  superuser = createTestClient();
  superuser.autoCancellation(false);
  await superuser.collection('_superusers').authWithPassword(process.env.PB_ADMIN_EMAIL!, process.env.PB_ADMIN_PASSWORD!);
  for (const role of SIGNED_IN) {
    clients[role] = await signUp();
    ids[role] = clients[role].authStore.record!.id;
  }
  clients.anonymous = createTestClient();
  clients.anonymous.autoCancellation(false);

  shared = await makeBlueprint('shared');
  secret = await makeBlueprint('private');
  open = await makeBlueprint('public');
  const workspace = await superuser.collection('workspaces').create({ owner: ids.outsider, name: 'Other' });
  const blueprint = await superuser.collection('blueprints').create({
    owner: ids.outsider, workspace: workspace.id, title: 'Other', visibility: 'private',
  });
  foreign = { workspace, blueprint };
});

describe('users', () => {
  it('shows an account only to itself', async () => {
    expect(await whoCan((pb) => pb.collection('users').getOne(ids.owner))).toEqual(['owner']);
    for (const role of SIGNED_IN) {
      const list = await clients[role].collection('users').getFullList();
      expect(list.map((user) => user.id)).toEqual([ids[role]]);
    }
    expect(await clients.anonymous.collection('users').getFullList()).toEqual([]);
  });

  it('lets an account be changed only by itself', async () => {
    expect(await whoCan((pb) => pb.collection('users').update(ids.owner, { displayName: 'New' }))).toEqual(['owner']);
  });

  it('still allows sign-up', async () => {
    const password = testDataFactory.password();
    expect(await allowed(clients.anonymous.collection('users').create({
      email: testDataFactory.email(), password, passwordConfirm: password,
    }))).toBe(true);
  });
});

describe('workspaces', () => {
  it('belong to their owner', async () => {
    const id = shared.workspace.id;
    expect(await whoCan((pb) => pb.collection('workspaces').getOne(id))).toEqual(['owner']);
    expect(await whoCan((pb) => pb.collection('workspaces').update(id, { name: 'Renamed' }))).toEqual(['owner']);
  });

  it('can only be created for oneself', async () => {
    expect(await whoCan((pb) => pb.collection('workspaces').create({ owner: ids.owner, name: 'Planted' }))).toEqual(['owner']);
  });

  it('cannot be handed to another account', async () => {
    expect(await allowed(clients.owner.collection('workspaces').update(shared.workspace.id, { owner: ids.outsider }))).toBe(false);
  });
});

describe('blueprints', () => {
  it('follow their visibility for reading', async () => {
    const readers = (id: string) => whoCan((pb) => pb.collection('blueprints').getOne(id));
    expect(await readers(open.blueprint.id)).toEqual(ROLES);
    expect(await readers(shared.blueprint.id)).toEqual(['owner', 'admin', 'editor', 'viewer']);
    expect(await readers(secret.blueprint.id)).toEqual(['owner']);
  });

  it('can be edited by the owner and accepted editors', async () => {
    const writers = (id: string) => whoCan((pb) => pb.collection('blueprints').update(id, { title: 'Edited' }));
    expect(await writers(shared.blueprint.id)).toEqual(['owner', 'admin', 'editor']);
    expect(await writers(open.blueprint.id)).toEqual(['owner', 'admin', 'editor']);
    expect(await writers(secret.blueprint.id)).toEqual(['owner']);
  });

  it('can only be created in a workspace of the creator', async () => {
    expect(await whoCan((pb, role) => pb.collection('blueprints').create({
      owner: ids[role] ?? ids.owner, workspace: shared.workspace.id, title: 'Planted', visibility: 'public',
    }))).toEqual(['owner']);
    expect(await allowed(clients.outsider.collection('blueprints').create({
      owner: ids.owner, workspace: foreign.workspace.id, title: 'Planted', visibility: 'public',
    }))).toBe(false);
  });

  it('cannot change hands or leave the owner through an edit', async () => {
    const id = shared.blueprint.id;
    expect(await allowed(clients.editor.collection('blueprints').update(id, { owner: ids.editor }))).toBe(false);
    expect(await allowed(clients.admin.collection('blueprints').update(id, { visibility: 'public' }))).toBe(false);
    expect(await allowed(clients.owner.collection('blueprints').update(id, { owner: ids.outsider }))).toBe(false);
    expect(await allowed(clients.owner.collection('blueprints').update(id, { workspace: foreign.workspace.id }))).toBe(false);
  });

  it('can be moved by the owner between their own workspaces', async () => {
    const other = await superuser.collection('workspaces').create({ owner: ids.owner, name: 'Second' });
    const id = open.blueprint.id;
    expect(await allowed(clients.owner.collection('blueprints').update(id, { workspace: other.id }))).toBe(true);
  });

  it('can only be deleted by the owner', async () => {
    const extra = await makeBlueprint('shared');
    expect(await whoCan((pb) => pb.collection('blueprints').delete(extra.blueprint.id), [...ROLES].reverse())).toEqual(['owner']);
  });
});

describe('items', () => {
  it('are readable exactly when their blueprint is', async () => {
    const readers = (id: string) => whoCan((pb) => pb.collection('items').getOne(id));
    expect(await readers(open.item.id)).toEqual(ROLES);
    expect(await readers(shared.item.id)).toEqual(['owner', 'admin', 'editor', 'viewer']);
    expect(await readers(secret.item.id)).toEqual(['owner']);
  });

  it('are listed only for readable blueprints', async () => {
    const list = await clients.outsider.collection('items').getFullList();
    const blueprints = new Set(list.map((item) => item.blueprint));
    expect(blueprints.has(shared.blueprint.id)).toBe(false);
    expect(blueprints.has(secret.blueprint.id)).toBe(false);
  });

  it('are writable by the owner and accepted editors', async () => {
    const id = shared.blueprint.id;
    const writers: Role[] = ['owner', 'admin', 'editor'];
    expect(await whoCan((pb) => pb.collection('items').create(itemData(id)))).toEqual(writers);
    expect(await whoCan((pb) => pb.collection('items').update(shared.item.id, { content: 'Edited' }))).toEqual(writers);
    expect(await whoCan(async (pb) => {
      const item = await superuser.collection('items').create(itemData(id));
      return pb.collection('items').delete(item.id);
    })).toEqual(writers);
    expect(await whoCan((pb) => pb.collection('items').update(open.item.id, { content: 'Edited' }))).toEqual(writers);
    expect(await whoCan((pb) => pb.collection('items').update(secret.item.id, { content: 'Edited' }))).toEqual(['owner']);
  });

  it('cannot be moved to, or nested under, another blueprint', async () => {
    expect(await allowed(clients.owner.collection('items').update(shared.item.id, { blueprint: foreign.blueprint.id }))).toBe(false);
    const foreignItem = await superuser.collection('items').create(itemData(foreign.blueprint.id));
    expect(await allowed(clients.outsider.collection('items').update(foreignItem.id, { parent: shared.item.id }))).toBe(false);
    expect(await allowed(clients.outsider.collection('items').create({
      ...itemData(foreign.blueprint.id), parent: shared.item.id,
    }))).toBe(false);
  });

  it('can be nested and un-nested inside one blueprint', async () => {
    const child = await clients.editor.collection('items').create({ ...itemData(shared.blueprint.id), parent: shared.item.id });
    expect(child.parent).toBe(shared.item.id);
    expect((await clients.editor.collection('items').update(child.id, { parent: null })).parent).toBe('');
    expect((await clients.editor.collection('items').update(child.id, { parent: shared.item.id })).parent).toBe(shared.item.id);
  });
});

describe('collaborators', () => {
  it('are visible to the owner and the person invited', async () => {
    const id = shared.collaborators.viewer.id;
    expect(await whoCan((pb) => pb.collection('collaborators').getOne(id))).toEqual(['owner', 'viewer']);
  });

  it('can only be invited by the owner, and never pre-accepted', async () => {
    const invite = (extra = {}) => ({
      blueprint: shared.blueprint.id, user: ids.outsider, permissionLevel: 'viewer', invitedAt: new Date().toISOString(), ...extra,
    });
    expect(await allowed(clients.owner.collection('collaborators').create(invite({ acceptedAt: new Date().toISOString() })))).toBe(false);
    const roles = [...ROLES].reverse();
    expect(await whoCan((pb) => pb.collection('collaborators').create(invite()), roles)).toEqual(['owner']);
    const [created] = await superuser.collection('collaborators').getFullList({ filter: `user = "${ids.outsider}"` });
    await superuser.collection('collaborators').delete(created!.id);
  });

  it('cannot raise their own permission or switch blueprint', async () => {
    const { viewer } = shared.collaborators;
    const update = (data: object) => allowed(clients.viewer.collection('collaborators').update(viewer.id, data));
    expect(await update({ permissionLevel: 'admin' })).toBe(false);
    expect(await update({ blueprint: foreign.blueprint.id })).toBe(false);
    expect(await update({ user: ids.outsider })).toBe(false);
  });

  it('can be managed by the owner, who cannot accept for them', async () => {
    const { viewer, pending } = shared.collaborators;
    const update = (id: string, data: object) => allowed(clients.owner.collection('collaborators').update(id, data));
    expect(await update(viewer.id, { permissionLevel: 'viewer' })).toBe(true);
    expect(await update(pending.id, { acceptedAt: new Date().toISOString() })).toBe(false);
    expect(await update(viewer.id, { user: ids.outsider })).toBe(false);
  });

  it('can accept their own invitation and gain access', async () => {
    const extra = await makeBlueprint('shared');
    const pb = clients.pending;
    expect(await allowed(pb.collection('items').getOne(extra.item.id))).toBe(false);
    await pb.collection('collaborators').update(extra.collaborators.pending.id, { acceptedAt: new Date().toISOString() });
    expect(await allowed(pb.collection('items').getOne(extra.item.id))).toBe(true);
  });

  it('can be removed by the owner or leave', async () => {
    const extra = await makeBlueprint('shared');
    const { viewer, editor } = extra.collaborators;
    expect(await allowed(clients.outsider.collection('collaborators').delete(viewer.id))).toBe(false);
    expect(await allowed(clients.editor.collection('collaborators').delete(viewer.id))).toBe(false);
    expect(await allowed(clients.viewer.collection('collaborators').delete(viewer.id))).toBe(true);
    expect(await allowed(clients.owner.collection('collaborators').delete(editor.id))).toBe(true);
  });
});

describe('instances and their items', () => {
  let instance: RecordModel;
  let instanceItem: RecordModel;

  beforeAll(async () => {
    instance = await superuser.collection('instances').create({ blueprint: shared.blueprint.id, user: ids.owner, name: 'Run' });
    instanceItem = await superuser.collection('instanceItems').create(instanceItemData(instance.id));
  });

  it('can only be started for oneself from a readable blueprint', async () => {
    const start = (blueprint: string) => whoCan((pb, role) => pb.collection('instances').create({
      blueprint, user: ids[role] ?? ids.owner, name: 'Run',
    }));
    expect(await start(open.blueprint.id)).toEqual(SIGNED_IN);
    expect(await start(shared.blueprint.id)).toEqual(['owner', 'admin', 'editor', 'viewer']);
    expect(await allowed(clients.outsider.collection('instances').create({
      blueprint: open.blueprint.id, user: ids.owner, name: 'Run',
    }))).toBe(false);
  });

  it('are private to the person running them', async () => {
    expect(await whoCan((pb) => pb.collection('instances').getOne(instance.id))).toEqual(['owner']);
    expect(await whoCan((pb) => pb.collection('instances').update(instance.id, { progress: 5 }))).toEqual(['owner']);
    expect(await whoCan((pb) => pb.collection('instanceItems').getOne(instanceItem.id))).toEqual(['owner']);
    expect(await whoCan((pb) => pb.collection('instanceItems').update(instanceItem.id, { isCompleted: true }))).toEqual(['owner']);
    expect(await whoCan((pb) => pb.collection('instanceItems').create(instanceItemData(instance.id)))).toEqual(['owner']);
    expect(await clients.outsider.collection('instanceItems').getFullList()).toEqual([]);
    expect(await whoCan(async (pb) => {
      const item = await superuser.collection('instanceItems').create(instanceItemData(instance.id));
      return pb.collection('instanceItems').delete(item.id);
    })).toEqual(['owner']);
  });

  it('cannot be moved across the boundary', async () => {
    const mine = await superuser.collection('instances').create({ blueprint: open.blueprint.id, user: ids.outsider, name: 'Run' });
    const item = await superuser.collection('instanceItems').create(instanceItemData(mine.id));
    const pb = clients.outsider;
    expect(await allowed(pb.collection('instances').update(mine.id, { user: ids.owner }))).toBe(false);
    expect(await allowed(pb.collection('instances').update(mine.id, { blueprint: secret.blueprint.id }))).toBe(false);
    expect(await allowed(pb.collection('instanceItems').update(item.id, { instance: instance.id }))).toBe(false);
    expect(await allowed(pb.collection('instanceItems').update(item.id, { parent: instanceItem.id }))).toBe(false);
    expect(await allowed(pb.collection('instanceItems').create({ ...instanceItemData(mine.id), parent: instanceItem.id }))).toBe(false);
    expect(await allowed(pb.collection('instanceItems').create({ ...instanceItemData(mine.id), parent: item.id }))).toBe(true);
  });
});

describe('server-written collections', () => {
  it('refuse notifications written by users', async () => {
    const data = { user: ids.owner, type: 'system', title: 'Hello' };
    expect(await whoCan((pb) => pb.collection('notifications').create(data))).toEqual([]);
  });

  it('show notifications to the recipient, who can mark them read', async () => {
    const note = await superuser.collection('notifications').create({ user: ids.owner, type: 'system', title: 'Hello' });
    expect(await whoCan((pb) => pb.collection('notifications').getOne(note.id))).toEqual(['owner']);
    expect(await whoCan((pb) => pb.collection('notifications').update(note.id, { isRead: true }))).toEqual(['owner']);
    expect(await allowed(clients.owner.collection('notifications').update(note.id, { user: ids.outsider }))).toBe(false);
  });

  it('refuse activity written by users', async () => {
    const data = { user: ids.owner, resourceType: 'blueprint', resourceId: shared.blueprint.id, action: 'update' };
    expect(await whoCan((pb) => pb.collection('activityLog').create(data))).toEqual([]);
  });

  it('show blueprint activity to accepted collaborators only', async () => {
    const entry = await superuser.collection('activityLog').create({
      user: ids.owner, resourceType: 'blueprint', resourceId: shared.blueprint.id, action: 'update',
    });
    expect(await whoCan((pb) => pb.collection('activityLog').getOne(entry.id))).toEqual(['owner', 'admin', 'editor', 'viewer']);
    expect(await whoCan((pb) => pb.collection('activityLog').update(entry.id, { action: 'delete' }))).toEqual([]);
  });

  it('keep stored provider keys away from every account', async () => {
    const secretRecord = await superuser.collection('providerSecrets').create({
      user: ids.owner, kind: 'llm', provider: 'openai', ciphertext: 'sealed',
    });
    expect(await whoCan((pb) => pb.collection('providerSecrets').getOne(secretRecord.id))).toEqual([]);
    expect(await whoCan((pb) => pb.collection('providerSecrets').getFullList())).toEqual([]);
    expect(await whoCan((pb) => pb.collection('providerSecrets').update(secretRecord.id, { ciphertext: 'x' }))).toEqual([]);
    expect(await whoCan((pb) => pb.collection('providerSecrets').delete(secretRecord.id))).toEqual([]);
    expect(await whoCan((pb) => pb.collection('providerSecrets').create({
      user: ids.owner, kind: 'webResearch', provider: 'exa', ciphertext: 'x',
    }))).toEqual([]);
  });
});
