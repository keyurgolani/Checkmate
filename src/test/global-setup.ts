/**
 * Gives the whole test run one PocketBase server with the shipped schema.
 */
import { startPocketBase } from './pocketbase-server';

export default async function setup() {
  const server = await startPocketBase();
  Object.assign(process.env, {
    POCKETBASE_URL: server.url,
    TEST_POCKETBASE_URL: server.url,
    PB_ADMIN_EMAIL: server.adminEmail,
    PB_ADMIN_PASSWORD: server.adminPassword,
  });

  try {
    const { ensureSchemaInitialized } = await import('../lib/services/schema-init');
    const log = console.log;
    console.log = () => {};
    const ready = await ensureSchemaInitialized().finally(() => { console.log = log; });
    if (!ready) throw new Error('Schema import failed');
  } catch (error) {
    await server.stop();
    throw error;
  }

  return () => server.stop();
}
