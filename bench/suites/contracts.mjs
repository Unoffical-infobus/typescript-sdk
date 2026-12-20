/**
 * Контракты поверх клиента: сколько стоит `withContracts` в strict и off.
 *
 * Subpath `infobus-kz/contracts` зависит от peer-пакета
 * `@bejiihiu/design-contracts`. В devDependencies он есть, но если кто-то
 * поставил пакет без него — набор просто пропускается, а не роняет прогон.
 */

import { InfobusClient } from '../../dist/index.js';
import { fixture, mockTransport } from '../harness.mjs';

export const name = 'contracts';
export const title = 'контракты поверх клиента';

const ROUTE_AMOUNT = fixture('get-cities-6-routeamount.json');

const contracts = await import('../../dist/contracts/index.js').catch(() => null);

export function register(bench) {
  if (contracts === null) {
    return '@bejiihiu/design-contracts не установлен — набор пропущен';
  }

  const strict = contracts.withContracts(
    new InfobusClient({ fetch: mockTransport(ROUTE_AMOUNT).fetch }),
    { mode: 'strict' },
  );
  bench.add('withContracts strict routeAmount(6)', () => strict.routeAmount(6));

  const off = contracts.withContracts(
    new InfobusClient({ fetch: mockTransport(ROUTE_AMOUNT).fetch }),
    { mode: 'off' },
  );
  bench.add('withContracts off routeAmount(6)', () => off.routeAmount(6));
}
