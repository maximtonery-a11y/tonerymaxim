import { gzip } from 'node:zlib';
import { promisify } from 'node:util';
import { getProductsCache, type TmProduct } from './tm-products-cache.ts';
import { buildLabelCatalog } from './label-catalog-index.ts';

const compress = promisify(gzip);
async function prepare(products: TmProduct[]) {
  const groups = await buildLabelCatalog(products);
  const dictionary = JSON.stringify(
    [...groups.values()].map(({ mark }) => [mark.brand, mark.name, mark.kind, mark.color, mark.refs, ...(mark.badge ? [true] : [])]),
  );
  const compressed = await compress(dictionary, { level: 3 });
  return { groups, dictionary, compressed };
}
let current: { generation: string; ready: ReturnType<typeof prepare> } | undefined;
export async function labelCatalog() {
  const cache = await getProductsCache();
  if (current?.generation !== cache.generated_at) {
    const ready = prepare(cache.products);
    current = { generation: cache.generated_at, ready };
    void ready.catch(() => {
      if (current?.ready === ready) current = undefined;
    });
  }
  return current.ready;
}
