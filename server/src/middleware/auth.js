import crypto from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';

const DEFAULT_SESSION_TTL_SECONDS = 180 * 24 * 60 * 60; // 180 days

function toBase64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function fromBase64Url(input) {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64').toString('utf8');
}

function signHmac(data, secret) {
  return toBase64Url(crypto.createHmac('sha256', secret).update(data).digest());
}

export function signSessionToken(
  user,
  secret,
  ttlSeconds = DEFAULT_SESSION_TTL_SECONDS
) {
  if (!secret || typeof secret !== 'string') {
    throw new Error('AUTH_TOKEN_SECRET is required to sign session tokens.');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const header = toBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = toBase64Url(
    JSON.stringify({
      email: String(user.email || '').trim().toLowerCase(),
      sub: String(user.sub || ''),
      name: String(user.name || ''),
      picture: String(user.picture || ''),
      iat: nowSec,
      exp: nowSec + ttlSeconds,
    })
  );
  const signingInput = `${header}.${payload}`;
  const signature = signHmac(signingInput, secret);
  return `${signingInput}.${signature}`;
}

export function verifySessionToken(token, secret) {
  if (!token || typeof token !== 'string' || !secret) {
    return null;
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    return null;
  }
  const [header, payload, signature] = parts;
  const expectedSig = signHmac(`${header}.${payload}`, secret);
  const sigBuf = Buffer.from(signature, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const decoded = JSON.parse(fromBase64Url(payload));
    const nowSec = Math.floor(Date.now() / 1000);
    if (!decoded.email || typeof decoded.exp !== 'number' || decoded.exp <= nowSec) {
      return null;
    }
    return {
      email: String(decoded.email).trim().toLowerCase(),
      sub: String(decoded.sub || ''),
      name: String(decoded.name || ''),
      picture: String(decoded.picture || ''),
    };
  } catch {
    return null;
  }
}

export async function verifyGoogleIdToken(idToken, googleClientId, oauthClient) {
  const trimmedToken = typeof idToken === 'string' ? idToken.trim() : '';
  const trimmedClientId =
    typeof googleClientId === 'string' ? googleClientId.trim() : '';
  if (!trimmedToken) {
    throw new Error('Google ID token is required.');
  }
  if (!trimmedClientId) {
    throw new Error('Server GOOGLE_CLIENT_ID is not configured.');
  }

  const client = oauthClient || new OAuth2Client(trimmedClientId);
  const ticket = await client.verifyIdToken({
    idToken: trimmedToken,
    audience: trimmedClientId,
  });
  const payload = ticket.getPayload();
  if (!payload || !payload.email || payload.email_verified === false) {
    throw new Error('Google account email could not be verified.');
  }

  return {
    email: payload.email.trim().toLowerCase(),
    sub: payload.sub || '',
    name: payload.name || '',
    picture: payload.picture || '',
  };
}

export function requireAuthSession(tokenSecret) {
  return (req, res, next) => {
    const header = String(req.headers.authorization || '').trim();
    const match = /^Bearer\s+(.+)$/i.exec(header);
    const token = match ? match[1].trim() : '';
    const verified = verifySessionToken(token, tokenSecret);
    if (!verified) {
      return res.status(401).json({
        error: 'Unauthorized: please sign in with Google to access cloud backups.',
      });
    }
    req.auth = verified;
    return next();
  };
}
