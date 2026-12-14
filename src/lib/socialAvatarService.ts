/**
 * Social Avatar Discovery Service
 * Queries multiple social networks (WhatsApp, Gravatar, GitHub, Telegram, Google/Unavatar, Libravatar, Reddit)
 * using a user's email address or phone number.
 */

import crypto from 'crypto';

export interface SocialProfileAvatar {
  id: string;
  network: 'whatsapp' | 'gravatar' | 'github' | 'unavatar' | 'telegram' | 'libravatar' | 'reddit';
  networkName: string;
  emoji: string;
  avatarUrl: string;
  sourceLabel: string;
  identifier: string;
  profileUrl: string | null;
  displayName: string | null;
  bio?: string | null;
  verified: boolean;
  resolution?: string;
}

export interface SocialLookupResponse {
  success: boolean;
  query: {
    email: string | null;
    phone: string | null;
    username: string | null;
  };
  totalFound: number;
  profiles: SocialProfileAvatar[];
  errors?: string[];
}

/**
 * Normalizes phone number into international digits without leading zeroes or plus signs.
 * (e.g. 0700000000 -> 40700000000)
 */
export function normalizePhoneNumber(raw: string): string {
  let clean = String(raw || '').replace(/\D/g, '');
  if (clean.startsWith('00')) {
    clean = clean.slice(2);
  } else if (clean.startsWith('0') && clean.length === 10) {
    clean = '40' + clean.slice(1);
  } else if (clean.length === 9 && clean.startsWith('7')) {
    clean = '40' + clean;
  }
  return clean;
}

/**
 * Checks if a remote image URL is reachable and returns valid image content
 */
async function verifyImageUrl(url: string, timeoutMs = 4000): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const resp = await fetch(url, {
      method: 'HEAD',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AlexiaSocialSync/2.0',
        Accept: 'image/*,*/*',
      },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (resp.status >= 200 && resp.status < 300) {
      const contentType = resp.headers.get('content-type') || '';
      // If content-type is specified, ensure it's an image
      if (contentType && !contentType.startsWith('image/')) {
        return false;
      }
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Searches for profile pictures across multiple social networks
 */
export async function searchSocialProfiles(options: {
  email?: string;
  phone?: string;
  username?: string;
  waSock?: any; // Baileys WASocket if connected
}): Promise<SocialLookupResponse> {
  const email = (options.email || '').trim().toLowerCase();
  const rawPhone = (options.phone || '').trim();
  const cleanPhone = rawPhone ? normalizePhoneNumber(rawPhone) : '';
  let username = (options.username || '').trim();

  // If no username provided, extract handle from email (e.g. savinalexandru2002 from savinalexandru2002@gmail.com)
  if (!username && email && email.includes('@')) {
    username = email.split('@')[0];
  }

  const profiles: SocialProfileAvatar[] = [];
  const errors: string[] = [];
  const lookupTasks: Promise<void>[] = [];

  // ==================== 1. WHATSAPP (Via Phone Number & Baileys) ====================
  if (cleanPhone && options.waSock && typeof options.waSock.profilePictureUrl === 'function') {
    lookupTasks.push(
      (async () => {
        try {
          const jid = `${cleanPhone}@s.whatsapp.net`;
          const ppUrl = await options.waSock.profilePictureUrl(jid, 'image').catch(() => null);
          if (ppUrl && typeof ppUrl === 'string' && ppUrl.startsWith('http')) {
            profiles.push({
              id: `wa-${cleanPhone}`,
              network: 'whatsapp',
              networkName: 'WhatsApp',
              emoji: '🟢',
              avatarUrl: ppUrl,
              sourceLabel: 'WhatsApp Cloud Multi-Device',
              identifier: `+${cleanPhone}`,
              profileUrl: `https://wa.me/${cleanPhone}`,
              displayName: `WhatsApp Contact (+${cleanPhone})`,
              verified: true,
              resolution: 'Full HD WhatsApp CDN',
            });
          }
        } catch (err: any) {
          // Privacy restrictions or phone not on WhatsApp
        }
      })()
    );
  }

  // ==================== 2. GRAVATAR / WORDPRESS (Via Email MD5) ====================
  if (email && email.includes('@')) {
    lookupTasks.push(
      (async () => {
        try {
          const hash = crypto.createHash('md5').update(email).digest('hex');
          const gravatarUrl = `https://www.gravatar.com/avatar/${hash}?s=500&d=404`;
          const exists = await verifyImageUrl(gravatarUrl);

          if (exists) {
            // Also attempt to get profile name from Gravatar JSON API
            let gravatarName: string | null = null;
            let gravatarBio: string | null = null;
            let gravatarProfileUrl = `https://gravatar.com/${hash}`;
            try {
              const res = await fetch(`https://en.gravatar.com/${hash}.json`, {
                headers: { 'User-Agent': 'AlexiaSocialSync/2.0' },
              });
              if (res.ok) {
                const data = await res.json();
                const entry = data?.entry?.[0];
                if (entry) {
                  gravatarName = entry.displayName || entry.preferredUsername || null;
                  gravatarBio = entry.aboutMe || null;
                  gravatarProfileUrl = entry.profileUrl || gravatarProfileUrl;
                }
              }
            } catch {}

            profiles.push({
              id: `gravatar-${hash}`,
              network: 'gravatar',
              networkName: 'Gravatar / WordPress',
              emoji: '🟣',
              avatarUrl: gravatarUrl,
              sourceLabel: 'Gravatar Public Identity',
              identifier: email,
              profileUrl: gravatarProfileUrl,
              displayName: gravatarName || 'Profil Gravatar',
              bio: gravatarBio,
              verified: true,
              resolution: '500×500 px',
            });
          }
        } catch (err: any) {
          errors.push(`Gravatar: ${err?.message || err}`);
        }
      })()
    );
  }

  // ==================== 3. GITHUB (Via Email Search & Username) ====================
  if (email || username) {
    lookupTasks.push(
      (async () => {
        try {
          let foundUser: any = null;

          // Search by email first
          if (email) {
            try {
              const searchRes = await fetch(
                `https://api.github.com/search/users?q=${encodeURIComponent(email)}+in:email`,
                {
                  headers: { 'User-Agent': 'Alexia-Social-Sync' },
                }
              );
              if (searchRes.ok) {
                const data = await searchRes.json();
                if (data.total_count > 0 && data.items?.[0]) {
                  foundUser = data.items[0];
                }
              }
            } catch {}
          }

          // Search by username or common variants if not found by email
          const candidateUsernames = [username, `${username}-prog`, `${username}2002`].filter(Boolean);
          if (!foundUser) {
            for (const u of candidateUsernames) {
              try {
                const userRes = await fetch(`https://api.github.com/users/${encodeURIComponent(u)}`, {
                  headers: { 'User-Agent': 'Alexia-Social-Sync' },
                });
                if (userRes.ok) {
                  foundUser = await userRes.json();
                  break;
                }
              } catch {}
            }
          }

          if (foundUser && foundUser.avatar_url) {
            profiles.push({
              id: `github-${foundUser.login || username}`,
              network: 'github',
              networkName: 'GitHub',
              emoji: '🐙',
              avatarUrl: `${foundUser.avatar_url}&s=400`,
              sourceLabel: 'GitHub Developer Profile',
              identifier: `@${foundUser.login || username}`,
              profileUrl: foundUser.html_url || `https://github.com/${foundUser.login || username}`,
              displayName: foundUser.name || foundUser.login || username,
              bio: foundUser.bio || null,
              verified: true,
              resolution: 'High-Res GitHub CDN',
            });
          }
        } catch (err: any) {
          errors.push(`GitHub: ${err?.message || err}`);
        }
      })()
    );
  }

  // ==================== 4. UNIVERSAL WEB & GOOGLE IDENTITY (Unavatar) ====================
  if (email) {
    lookupTasks.push(
      (async () => {
        try {
          const unavatarUrl = `https://unavatar.io/${encodeURIComponent(email)}?fallback=false`;
          const exists = await verifyImageUrl(unavatarUrl, 4500);

          if (exists) {
            // Avoid duplicate if it returns the exact same image as Gravatar
            const isDuplicate = profiles.some((p) => p.avatarUrl === unavatarUrl);
            if (!isDuplicate) {
              profiles.push({
                id: `unavatar-email-${email}`,
                network: 'unavatar',
                networkName: 'Google / Web Identity',
                emoji: '🌐',
                avatarUrl: unavatarUrl,
                sourceLabel: 'Universal Multi-Network Sync',
                identifier: email,
                profileUrl: null,
                displayName: 'Web Social Identity',
                verified: true,
                resolution: 'Web Multi-Source',
              });
            }
          }
        } catch {}
      })()
    );
  }

  // ==================== 5. LIBRAVATAR (Federated Open Identity) ====================
  if (email && email.includes('@')) {
    lookupTasks.push(
      (async () => {
        try {
          const hash = crypto.createHash('md5').update(email).digest('hex');
          const libravatarUrl = `https://seccdn.libravatar.org/avatar/${hash}?d=404&s=500`;
          const exists = await verifyImageUrl(libravatarUrl, 3500);

          if (exists) {
            profiles.push({
              id: `libravatar-${hash}`,
              network: 'libravatar',
              networkName: 'Libravatar',
              emoji: '🛡️',
              avatarUrl: libravatarUrl,
              sourceLabel: 'Libravatar Open Federated Profile',
              identifier: email,
              profileUrl: `https://www.libravatar.org/`,
              displayName: 'Libravatar Federated User',
              verified: true,
              resolution: '500×500 px',
            });
          }
        } catch {}
      })()
    );
  }

  // ==================== 6. TELEGRAM (Via Handle / Username) ====================
  if (username) {
    lookupTasks.push(
      (async () => {
        try {
          const tgUrl = `https://unavatar.io/telegram/${encodeURIComponent(username)}?fallback=false`;
          const exists = await verifyImageUrl(tgUrl, 4000);
          if (exists) {
            profiles.push({
              id: `tg-${username}`,
              network: 'telegram',
              networkName: 'Telegram',
              emoji: '✈️',
              avatarUrl: tgUrl,
              sourceLabel: 'Telegram Public Profile',
              identifier: `@${username}`,
              profileUrl: `https://t.me/${username}`,
              displayName: `@${username} (Telegram)`,
              verified: true,
              resolution: 'Telegram Avatar CDN',
            });
          }
        } catch {}
      })()
    );
  }

  // ==================== 7. REDDIT (Via Username) ====================
  if (username) {
    lookupTasks.push(
      (async () => {
        try {
          const redditUrl = `https://unavatar.io/reddit/${encodeURIComponent(username)}?fallback=false`;
          const exists = await verifyImageUrl(redditUrl, 3500);
          if (exists) {
            profiles.push({
              id: `reddit-${username}`,
              network: 'reddit',
              networkName: 'Reddit',
              emoji: '🤖',
              avatarUrl: redditUrl,
              sourceLabel: 'Reddit Snoo Profile',
              identifier: `u/${username}`,
              profileUrl: `https://www.reddit.com/user/${username}`,
              displayName: `u/${username}`,
              verified: true,
              resolution: 'Reddit Profile Picture',
            });
          }
        } catch {}
      })()
    );
  }

  // Await all parallel queries
  await Promise.allSettled(lookupTasks);

  // Deduplicate by avatarUrl
  const seenUrls = new Set<string>();
  const uniqueProfiles = profiles.filter((p) => {
    if (seenUrls.has(p.avatarUrl)) return false;
    seenUrls.add(p.avatarUrl);
    return true;
  });

  return {
    success: true,
    query: {
      email: email || null,
      phone: cleanPhone ? `+${cleanPhone}` : null,
      username: username || null,
    },
    totalFound: uniqueProfiles.length,
    profiles: uniqueProfiles,
    errors: errors.length > 0 ? errors : undefined,
  };
}
