import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import os from 'os';

// Mock electron before importing GoogleAuthService
const mockUserDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aura-auth-test-'));

vi.mock('electron', () => {
  return {
    app: {
      getPath: (name: string) => {
        if (name === 'userData') return mockUserDataDir;
        return os.tmpdir();
      },
    },
    shell: {
      openExternal: vi.fn(),
    },
    BrowserWindow: {
      getAllWindows: vi.fn(() => []),
    },
    safeStorage: {
      isEncryptionAvailable: vi.fn(() => true),
      encryptString: vi.fn((plain: string) => {
        // Mock AES-like encryption buffer
        const cipher = crypto.createCipheriv('aes-256-cbc', Buffer.alloc(32, 1), Buffer.alloc(16, 2));
        return Buffer.concat([cipher.update(plain, 'utf-8'), cipher.final()]);
      }),
      decryptString: vi.fn((buf: Buffer) => {
        const decipher = crypto.createDecipheriv('aes-256-cbc', Buffer.alloc(32, 1), Buffer.alloc(16, 2));
        return Buffer.concat([decipher.update(buf), decipher.final()]).toString('utf-8');
      }),
    },
  };
});

import { GoogleAuthService } from '../../electron/auth/googleAuth';

describe('Google OAuth 2.0 PKCE & Secure safeStorage Vault Service', () => {
  let authService: GoogleAuthService;

  beforeEach(() => {
    authService = GoogleAuthService.getInstance();
  });

  afterEach(() => {
    try {
      const vaultPath = path.join(mockUserDataDir, 'auth.vault');
      if (fs.existsSync(vaultPath)) fs.unlinkSync(vaultPath);
    } catch {}
  });

  it('generates cryptographic code_verifier conforming to RFC 7636 PKCE spec', () => {
    const verifier = authService.generateCodeVerifier();
    expect(verifier).toBeDefined();
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(verifier.length).toBeLessThanOrEqual(128);
    // RFC 7636 unreserved characters (base64url)
    expect(verifier).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('generates deterministic SHA-256 code_challenge from code_verifier', () => {
    const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
    const challenge = authService.generateCodeChallenge(verifier);

    const expected = crypto.createHash('sha256').update(verifier).digest('base64url');
    expect(challenge).toBe(expected);
    expect(challenge.length).toBeGreaterThan(0);
  });

  it('securely persists session to auth.vault and restores it', async () => {
    const profile = await authService.devLogin({
      id: 'goog_sub_987654',
      email: 'sara.architect@auranotes.io',
      name: 'Sara Connor',
    });

    expect(profile.email).toBe('sara.architect@auranotes.io');
    expect(authService.getCurrentUser()).toEqual(profile);

    // Verify auth.vault file exists on disk
    const vaultFile = path.join(mockUserDataDir, 'auth.vault');
    expect(fs.existsSync(vaultFile)).toBe(true);
    const vaultBytes = fs.readFileSync(vaultFile);
    expect(vaultBytes.length).toBeGreaterThan(0);

    // Re-init auth service to test vault loading
    await authService.init();
    expect(authService.getCurrentUser()?.email).toBe('sara.architect@auranotes.io');

    // Test logout wipes vault
    const loggedOut = await authService.logout();
    expect(loggedOut).toBe(true);
    expect(authService.getCurrentUser()).toBeNull();
    expect(fs.existsSync(vaultFile)).toBe(false);
  });
});

