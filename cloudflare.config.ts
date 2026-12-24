import { readFileSync, existsSync } from 'node:fs'
import { bindings, defineConfig, exports, triggers } from 'cf/config'
import * as entrypoint from './edge/index.ts' with { type: 'cf-worker' }

// Local deployment identifiers stay outside the repository and client.
const local = 'private/cloudflare.json'
const target = existsSync(local) ? JSON.parse(readFileSync(local,'utf8')) : {}
export default defineConfig({
  accountId: target.accountId,
  worker: {
    name: 'cowichan-mesh-coverage',
    entrypoint,
    exports: { DirectoryRefresh: exports.durableObject({ storage: 'sqlite' }) },
    compatibilityDate: '2026-12-24',
    workersDev: false,
    previewUrls: false,
    // Wildcard keeps queries on the bare /coverage URL working. The handler
    // passes unrelated prefixes to the existing custom domain unchanged.
    triggers: [
      triggers.fetch({ pattern: 'mesh.cowichan.org/coverage*', zone: 'cowichan.org' }),
      triggers.scheduled({ schedule: '*/15 * * * *' }),
    ],
    assets: { basePath: '/coverage', htmlHandling: 'none', notFoundHandling: 'none' },
    env: {
      ASSETS: bindings.assets(),
      CACHE: bindings.kv({ id: target.kvId ?? '0'.repeat(32) }),
      HEIGHTS: bindings.d1({ id:target.heightDb??'00000000-0000-4000-8000-000000000000',name:'mesh-coverage-heights' }),
      TURNSTILE_SITEKEY: bindings.text(String(target.sitekey??'')),
      TURNSTILE_HOSTNAMES: bindings.text('mesh.cowichan.org'),
      TURNSTILE_SECRET: target.sitekey?bindings.secret():undefined,
      MESHMAPPER_KEY: process.env.ENABLE_MESHMAPPER === '1' ? bindings.secret() : undefined,
    },
    observability: {
      enabled: true,
      redactQueryString: true,
      logs: { enabled: true, headSamplingRate: 0.1, invocationLogs: false },
      traces: { enabled: true, headSamplingRate: 0.01 },
    },
  },
})
