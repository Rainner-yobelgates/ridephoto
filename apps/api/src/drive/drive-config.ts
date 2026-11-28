export type DriveConfig = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  tokenKey: Buffer;
};

export function readDriveConfig(env = process.env): DriveConfig | undefined {
  const { GOOGLE_DRIVE_CLIENT_ID: clientId, GOOGLE_DRIVE_CLIENT_SECRET: clientSecret,
    GOOGLE_DRIVE_REDIRECT_URI: redirectUri, DRIVE_TOKEN_KEY: key } = env;
  const url = redirectUri && URL.parse(redirectUri);
  if (!clientId?.trim() || !clientSecret?.trim() || !redirectUri || !url ||
      !key || !/^[\da-f]{64}$/i.test(key) || url.username || url.password || url.search || url.hash ||
      url.pathname !== '/v1/photographer/drive/callback') return undefined;
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) return undefined;
  return { clientId, clientSecret, redirectUri, tokenKey: Buffer.from(key, 'hex') };
}
