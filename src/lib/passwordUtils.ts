import type { AuditFinding, VaultItem } from '../types/vault';

const LOWERCASE = 'abcdefghijkmnopqrstuvwxyz';
const UPPERCASE = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';
const AMBIGUOUS_EXTRA = 'lIO01';
const SYMBOLS = '!@#$%^&*-_=+?:';

const PASSPHRASE_WORDS = [
  'alpine', 'anchor', 'arch', 'aspen', 'atlas', 'aurora', 'badge', 'basil',
  'beacon', 'birch', 'bison', 'blade', 'bluff', 'brass', 'bridge', 'brook',
  'cabin', 'cairn', 'canal', 'canyon', 'cedar', 'chalk', 'chime', 'cider',
  'cipher', 'citadel', 'clay', 'cliff', 'clover', 'cobalt', 'comet', 'compass',
  'copper', 'coral', 'crest', 'crown', 'crystal', 'current', 'cypress', 'dagger',
  'delta', 'drift', 'dune', 'eagle', 'ember', 'enamel', 'epoch', 'falcon',
  'ferry', 'field', 'finch', 'fjord', 'flint', 'flora', 'forge', 'fossil',
  'frost', 'gable', 'garnet', 'glacier', 'granite', 'grove', 'harbor', 'hazel',
  'hearth', 'helium', 'heron', 'hollow', 'horizon', 'index', 'indigo', 'ingot',
  'iron', 'island', 'ivory', 'jasper', 'jetty', 'juniper', 'kelp', 'kestrel',
  'keystone', 'kiln', 'knoll', 'lagoon', 'lantern', 'larch', 'laurel', 'ledger',
  'lichen', 'linen', 'lodge', 'loom', 'lotus', 'lunar', 'lynx', 'maple',
  'marble', 'marsh', 'meadow', 'meridian', 'mesa', 'mica', 'mill', 'mineral',
  'mint', 'mirror', 'monolith', 'moraine', 'moss', 'nebula', 'nectar', 'nickel',
  'north', 'oak', 'oasis', 'obsidian', 'ochre', 'olive', 'onyx', 'opal',
  'orbit', 'orchard', 'osprey', 'otter', 'outpost', 'oxide', 'paddock', 'palisade',
  'parcel', 'parlor', 'pass', 'pebble', 'pelican', 'pendulum', 'pewter', 'phoenix',
  'pillar', 'pine', 'pioneer', 'plaza', 'plume', 'polar', 'poplar', 'portal',
  'prairie', 'prism', 'pulse', 'quarry', 'quartz', 'quiver', 'radial', 'ravine',
  'redwood', 'reef', 'relay', 'ridge', 'river', 'rivet', 'robin', 'rowan',
  'saffron', 'sage', 'schooner', 'sequoia', 'shale', 'shelter', 'sierra', 'signal',
  'silica', 'silver', 'slate', 'solstice', 'spruce', 'starling', 'steeple', 'stone',
  'stratum', 'summit', 'sundial', 'sycamore', 'talon', 'tarn', 'terrace', 'thistle',
  'timber', 'titanium', 'topaz', 'torrent', 'tower', 'transit', 'travertine', 'tundra',
  'turbine', 'umber', 'valley', 'valve', 'vanguard', 'vector', 'velvet', 'verbena',
  'vermilion', 'vertex', 'vesper', 'viaduct', 'vigor', 'vista', 'walnut', 'warden',
  'wayfarer', 'weir', 'willow', 'windlass', 'wren', 'yarrow', 'zenith', 'zephyr',
  'zircon', 'zurich', 'bern', 'basel', 'geneva', 'lucerne', 'lugano', 'davos',
  'matterhorn', 'rhone', 'aare', 'limmat', 'vault', 'aegis', 'bastion', 'canton',
  'chronicle', 'conduit', 'datum', 'edifice', 'fulcrum', 'garrison', 'helix', 'lattice',
  'matrix', 'nexus', 'paragon', 'quorum', 'rampart', 'sentinel', 'talisman', 'verdict',
];

const COMMON_PATTERNS = [
  'password', 'qwerty', '123456', 'abcdef', 'admin', 'welcome', 'letmein', 'iloveyou', 'passw0rd', '000000',
];

/**
 * Unbiased cryptographically secure random integer in [0, max).
 */
export function secureRandomInt(max: number): number {
  if (max <= 1) return 0;
  const maxUint32 = 0xffffffff;
  const limit = maxUint32 - (maxUint32 % max);
  const buf = new Uint32Array(1);
  let val = 0;
  do {
    crypto.getRandomValues(buf);
    val = buf[0];
  } while (val >= limit);
  return val % max;
}

export interface PasswordGeneratorOptions {
  mode: 'random' | 'passphrase';
  length: number;
  uppercase: boolean;
  lowercase: boolean;
  numbers: boolean;
  symbols: boolean;
  excludeAmbiguous: boolean;
  wordCount: number;
  separator: '-' | '.' | '_' | ' ';
  capitalizeWords: boolean;
  includeWordNumber: boolean;
}

export const DEFAULT_GENERATOR_OPTIONS: PasswordGeneratorOptions = {
  mode: 'random',
  length: 20,
  uppercase: true,
  lowercase: true,
  numbers: true,
  symbols: true,
  excludeAmbiguous: true,
  wordCount: 5,
  separator: '-',
  capitalizeWords: true,
  includeWordNumber: true,
};

export function generateSecret(options: PasswordGeneratorOptions): string {
  if (options.mode === 'passphrase') {
    const words: string[] = [];
    for (let i = 0; i < options.wordCount; i++) {
      let word = PASSPHRASE_WORDS[secureRandomInt(PASSPHRASE_WORDS.length)];
      if (options.capitalizeWords) {
        word = word.charAt(0).toUpperCase() + word.slice(1);
      }
      words.push(word);
    }
    if (options.includeWordNumber) {
      const idx = secureRandomInt(words.length);
      words[idx] = `${words[idx]}${secureRandomInt(90) + 10}`;
    }
    return words.join(options.separator);
  }

  const pools: string[] = [];
  if (options.lowercase) {
    pools.push(options.excludeAmbiguous ? LOWERCASE : `${LOWERCASE}l`);
  }
  if (options.uppercase) {
    pools.push(options.excludeAmbiguous ? UPPERCASE : `${UPPERCASE}IO`);
  }
  if (options.numbers) {
    pools.push(options.excludeAmbiguous ? DIGITS : `${DIGITS}01`);
  }
  if (options.symbols) {
    pools.push(SYMBOLS);
  }
  if (pools.length === 0) {
    pools.push(LOWERCASE + UPPERCASE + DIGITS);
  }

  const combined = pools.join('');
  const chars: string[] = [];

  // Guarantee at least one character from each enabled pool
  for (const pool of pools) {
    if (chars.length < options.length) {
      chars.push(pool[secureRandomInt(pool.length)]);
    }
  }
  while (chars.length < options.length) {
    chars.push(combined[secureRandomInt(combined.length)]);
  }

  // Fisher-Yates shuffle using crypto.getRandomValues
  for (let i = chars.length - 1; i > 0; i--) {
    const j = secureRandomInt(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }

  return chars.join('');
}

export interface PasswordStrength {
  entropyBits: number;
  score: 0 | 1 | 2 | 3 | 4;
  label: 'Very Weak' | 'Weak' | 'Fair' | 'Strong' | 'Vault Grade';
  crackEstimate: string;
  hasCommonPattern: boolean;
}

export function evaluatePasswordStrength(password: string): PasswordStrength {
  if (!password) {
    return {
      entropyBits: 0,
      score: 0,
      label: 'Very Weak',
      crackEstimate: 'Instant',
      hasCommonPattern: false,
    };
  }

  const lower = password.toLowerCase();
  const hasCommonPattern =
    COMMON_PATTERNS.some((p) => lower.includes(p)) ||
    /(.)\1{3,}/.test(password);

  let charsetSize = 0;
  if (/[a-z]/.test(password)) charsetSize += 26;
  if (/[A-Z]/.test(password)) charsetSize += 26;
  if (/[0-9]/.test(password)) charsetSize += 10;
  if (/[^a-zA-Z0-9]/.test(password)) charsetSize += 32;
  if (AMBIGUOUS_EXTRA.length > 0 && charsetSize === 0) charsetSize = 26;

  // Estimate entropy with penalty for low character diversity or common patterns
  const uniqueChars = new Set(password).size;
  const diversityFactor = Math.min(1, uniqueChars / Math.min(password.length, 12));
  let entropyBits = Math.round(password.length * Math.log2(Math.max(charsetSize, 2)) * (0.55 + 0.45 * diversityFactor));
  if (hasCommonPattern) {
    entropyBits = Math.max(8, Math.round(entropyBits * 0.45));
  }

  let score: 0 | 1 | 2 | 3 | 4 = 0;
  let label: PasswordStrength['label'] = 'Very Weak';
  let crackEstimate = 'Under 1 minute';

  if (entropyBits >= 95 && password.length >= 14 && !hasCommonPattern) {
    score = 4;
    label = 'Vault Grade';
    crackEstimate = 'Centuries+ (offline GPU)';
  } else if (entropyBits >= 70 && password.length >= 12 && !hasCommonPattern) {
    score = 3;
    label = 'Strong';
    crackEstimate = 'Decades (offline GPU)';
  } else if (entropyBits >= 50 && password.length >= 10) {
    score = 2;
    label = 'Fair';
    crackEstimate = 'Months to years';
  } else if (entropyBits >= 32) {
    score = 1;
    label = 'Weak';
    crackEstimate = 'Hours to days';
  }

  return {
    entropyBits,
    score,
    label,
    crackEstimate,
    hasCommonPattern,
  };
}

export interface VaultAuditSummary {
  totalAuditedSecrets: number;
  healthScore: number | null;
  criticalCount: number;
  warningCount: number;
  reusedGroupsCount: number;
  findings: AuditFinding[];
}

export function runOfflineVaultAudit(items: VaultItem[]): VaultAuditSummary {
  const findings: AuditFinding[] = [];
  const passwordMap = new Map<string, VaultItem[]>();
  let totalAuditedSecrets = 0;
  const now = Date.now();
  const AGING_MS = 180 * 24 * 60 * 60 * 1000; // 180 days

  for (const item of items) {
    if (item.category === 'login' && item.fields.password) {
      totalAuditedSecrets += 1;
      const pw = item.fields.password;
      const strength = evaluatePasswordStrength(pw);

      const list = passwordMap.get(pw) ?? [];
      list.push(item);
      passwordMap.set(pw, list);

      if (pw.length < 10) {
        findings.push({
          id: `${item.id}-short`,
          itemId: item.id,
          itemTitle: item.title,
          category: item.category,
          severity: 'critical',
          type: 'short',
          summary: `Password is only ${pw.length} characters long`,
          recommendation: 'Replace with a randomly generated password of 16+ characters.',
        });
      } else if (strength.hasCommonPattern) {
        findings.push({
          id: `${item.id}-pattern`,
          itemId: item.id,
          itemTitle: item.title,
          category: item.category,
          severity: 'critical',
          type: 'pattern',
          summary: 'Contains a predictable dictionary or repeated character pattern',
          recommendation: 'Generate a fresh high-entropy password with zero dictionary words.',
        });
      } else if (strength.entropyBits < 52) {
        findings.push({
          id: `${item.id}-weak`,
          itemId: item.id,
          itemTitle: item.title,
          category: item.category,
          severity: 'critical',
          type: 'weak',
          summary: `Low cryptographic entropy (${strength.entropyBits} bits)`,
          recommendation: 'Upgrade to at least 75+ bits of entropy using mixed character sets.',
        });
      } else if (strength.entropyBits < 70) {
        findings.push({
          id: `${item.id}-fair`,
          itemId: item.id,
          itemTitle: item.title,
          category: item.category,
          severity: 'warning',
          type: 'weak',
          summary: `Moderate entropy (${strength.entropyBits} bits)`,
          recommendation: 'Consider increasing length to 20 characters for long-term resilience.',
        });
      }

      const lastChanged = Date.parse(item.passwordUpdatedAt ?? item.updatedAt);
      if (!Number.isNaN(lastChanged) && now - lastChanged > AGING_MS) {
        const days = Math.floor((now - lastChanged) / (24 * 60 * 60 * 1000));
        findings.push({
          id: `${item.id}-aging`,
          itemId: item.id,
          itemTitle: item.title,
          category: item.category,
          severity: 'warning',
          type: 'aging',
          summary: `Password unchanged for ${days} days`,
          recommendation: 'Rotate critical credentials periodically to limit breach exposure.',
        });
      }
    }

    if (item.category === 'identity_wifi' && item.fields.subtype === 'wifi') {
      totalAuditedSecrets += 1;
      if (item.fields.wifiSecurity === 'WEP' || item.fields.wifiSecurity === 'Open') {
        findings.push({
          id: `${item.id}-wifi-sec`,
          itemId: item.id,
          itemTitle: item.title,
          category: item.category,
          severity: 'warning',
          type: 'weak',
          summary: `Wi-Fi network uses legacy ${item.fields.wifiSecurity} security`,
          recommendation: 'Upgrade router encryption to WPA2/WPA3 Personal.',
        });
      } else if (item.fields.wifiPassword && item.fields.wifiPassword.length < 12) {
        findings.push({
          id: `${item.id}-wifi-len`,
          itemId: item.id,
          itemTitle: item.title,
          category: item.category,
          severity: 'warning',
          type: 'short',
          summary: `Wi-Fi passphrase is ${item.fields.wifiPassword.length} characters`,
          recommendation: 'Use at least 14 random characters for wireless keys.',
        });
      }
    }
  }

  let reusedGroupsCount = 0;
  for (const [, group] of passwordMap.entries()) {
    if (group.length > 1) {
      reusedGroupsCount += 1;
      for (const item of group) {
        findings.push({
          id: `${item.id}-reused`,
          itemId: item.id,
          itemTitle: item.title,
          category: item.category,
          severity: 'critical',
          type: 'reused',
          summary: `Password is reused across ${group.length} vault entries`,
          recommendation: 'Assign a unique generated password to isolate every account.',
        });
      }
    }
  }

  findings.sort((a, b) => {
    const order = { critical: 0, warning: 1, info: 2 };
    return order[a.severity] - order[b.severity];
  });

  const criticalCount = findings.filter((f) => f.severity === 'critical').length;
  const warningCount = findings.filter((f) => f.severity === 'warning').length;

  let healthScore: number | null = null;
  if (totalAuditedSecrets > 0) {
    const penalty = (criticalCount * 22 + warningCount * 8) / Math.max(1, totalAuditedSecrets * 0.75);
    healthScore = Math.max(0, Math.min(100, Math.round(100 - penalty)));
  }

  return {
    totalAuditedSecrets,
    healthScore,
    criticalCount,
    warningCount,
    reusedGroupsCount,
    findings,
  };
}

export function formatCardNumberMasked(raw: string): string {
  const compact = raw.replace(/\s+/g, '');
  if (!compact) return '•••• •••• •••• ••••';
  if (compact.length <= 4) return '•'.repeat(Math.max(4, compact.length));
  return `•••• •••• •••• ${compact.slice(-4)}`;
}

export function formatCardNumberGrouped(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const compact = trimmed.replace(/\s+/g, '');
  if (/^\d+$/.test(compact)) {
    return compact.replace(/(.{4})/g, '$1 ').trim();
  }
  return trimmed;
}

export function detectCardNetwork(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (/^4/.test(digits)) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(digits)) return 'Mastercard';
  if (/^3[47]/.test(digits)) return 'American Express';
  if (/^6(?:011|5)/.test(digits)) return 'Discover';
  return 'Payment Card';
}
