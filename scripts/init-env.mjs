import { randomBytes } from 'node:crypto'
import { writeFile } from 'node:fs/promises'

const secret = () => randomBytes(32).toString('hex')
const postgres = secret()
const app = secret()
const redis = secret()
const settings = [
  '# RidePhoto local development. Keep this file private.',
  `POSTGRES_PASSWORD=${postgres}`,
  `APP_DB_PASSWORD=${app}`,
  `REDIS_PASSWORD=${redis}`,
  `DATABASE_URL=postgresql://ridephoto_app:${app}@127.0.0.1:15432/ridephoto`,
  `REDIS_URL=redis://:${redis}@127.0.0.1:16379/0`,
  'PORT=3001',
  'NUXT_API_BASE=http://127.0.0.1:3001',
  '',
]

try {
  await writeFile(new URL('../.env', import.meta.url), settings.join('\n'), { flag: 'wx', mode: 0o600 })
  console.log('Created local .env.')
} catch (error) {
  if (error.code !== 'EEXIST') throw error
  console.log('Using existing .env.')
}
