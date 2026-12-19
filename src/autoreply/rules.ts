export interface ReplyRule {
  id: string;
  triggers: string[];
  replies: string[];
  unreleased?: string[];
  specific?: boolean;
}

export interface ReleaseSettings {
  released: boolean;
  website: string;
  pricing: string;
}

function rule(id: string, triggers: string, replies: string[], specific = false, unreleased?: string[]): ReplyRule {
  return { id, triggers: triggers.split('|'), replies, specific, unreleased };
}

export const defaultRules: readonly ReplyRule[] = [
  rule('download', 'how to download|how do i download|where download|where to download|where can i download|download link|how to get client|where can i get kaity|how do i install|how to install|download',
    [
      'You can purchase and download Kaity through our official website.\n\n1. Visit our website.\n2. Choose a plan and follow the Discord purchase link.\n3. Sign in to the dashboard.\n4. Follow the download and setup instructions.\n\nWebsite: {website_url}',
      'Open {website_url}, choose a license, and sign in to the dashboard. The Builder walks you through downloading and setting up Kaity.',
      'Start at {website_url}. After choosing a plan, sign in and follow the dashboard’s Builder and setup instructions.',
    ], false, [
      "Kaity hasn't been released yet. It will be available for purchase once released. Keep an eye on announcements for updates.",
      'Kaity isn’t available to download yet. We’ll post purchase and download details in announcements when it releases.',
      'Downloads open when Kaity releases. Watch announcements for the official launch and purchase information.',
    ]),
  rule('free', 'is it free|free client|get it for free|paid or free|free download|kaity free|free',
    [
      'Kaity is a paid client and is not available for free. Check our official pricing for available plans.',
      'Kaity requires a paid license. You can see available plans at {website_url}.',
      'The client is paid. The official website lists the current license options: {website_url}.',
    ], false, [
      'Kaity is a paid client. We’ll announce pricing and purchase availability before release.',
      'Kaity won’t be a free download. Keep an eye on announcements for pricing and purchase details.',
      'Kaity requires a paid license. Pricing and purchase availability will be announced.',
    ]),
  rule('pricing', 'how much|price|cost|pricing|lifetime price|how much is kaity|how much does kaity cost',
    [
      'Here are the current Kaity license options:\n\n{verified_pricing}\n\nYou can purchase through {website_url}.',
      'Current plans:\n{verified_pricing}\n\nSee {website_url} to purchase.',
      'Kaity’s verified pricing:\n{verified_pricing}\n\nThe purchase options are at {website_url}.',
    ], false, [
      "Kaity is a paid client. Official pricing will be announced once it's confirmed.",
      'Kaity will require a paid license. Check announcements for confirmed pricing.',
      'Pricing is still pending. We’ll share the official paid plans in announcements.',
    ]),
  rule('name', 'client name|whats the client called|what is the client called|name of client|what client is this|name',
    ['The client is called Kaity Client.', 'It’s called Kaity Client.', 'You’re looking for Kaity Client.']),
  rule('server-rules', 'does it bypass|is it undetectable|can i get banned|is it detectable|does it bypass anticheat|ban proof|bypass anticheat|undetectable',
    ['No client can guarantee that it is undetectable or ban-proof. Please follow the rules of the servers you play on.',
      'There’s no guarantee against detection or bans. Check the server’s rules before using any client.',
      'Server rules and enforcement vary. No client can promise you won’t be detected or banned.']),
  rule('release-date', 'when release|release date|when dropping|when client coming|when is kaity coming|eta|when launch|release when|when is release',
    ['Kaity is officially available! Visit {website_url} to get started.', 'Kaity is out. Visit {website_url} for access.', 'The client has released. Start at {website_url}.'],
    false, [
      "There's no confirmed release date yet. We'll announce it in the announcements channel when it's ready.",
      'There’s no confirmed launch date. We’ll post it in announcements when we have one.',
      'No release date has been confirmed. Watch announcements for the launch.',
    ]),
  rule('minecraft', 'what version|mc version|minecraft version|fabric|forge|supported versions|what mc|1 21 11',
    ['Kaity currently supports Minecraft 1.21.11 using Fabric.', 'Use Minecraft 1.21.11 with Fabric for Kaity.', 'The supported setup is Minecraft 1.21.11 on Fabric.']),
  rule('hwid', 'how to set hwid|hwid reset|hwid mismatch|change hwid|new pc|hwid|hardware id|set hwid',
    ['You can manage your HWID through the Kaity dashboard. If you’re experiencing a registration issue, please open a support ticket.',
      'Open the dashboard’s HWID tab to register or reset your device. Start a ticket if you get stuck.',
      'Device binding lives in the HWID tab. For a mismatch or registration error, open a support ticket.'], true),
  rule('license', 'how to redeem|activate license|where key|license not working|invalid key|redeem key|redeem license|license activation',
    ['Log in to your Kaity dashboard and follow the license activation instructions. If your license isn’t working, open a support ticket. Never share your license key in general chat.',
      'Use the dashboard activation form to redeem your license. If it fails, open a ticket and keep the key out of public chat.',
      'Redeem your key after signing in to the dashboard. Staff can help privately with license errors.'], true),
  rule('media', 'media rank|free media license|how to apply media|content creator|media partner|media',
    ['Want to become a Kaity media partner? Open a ticket and ask staff how to apply.',
      'For media applications, open a support ticket and ask about the current criteria.',
      'Staff can confirm whether media applications are open. Ask in a support ticket.']),
  rule('support', 'client not working|game crashing|need help|client not loading|installation error|crash|crashing|not working|error',
    ['Open a support ticket and tell staff what happened.',
      'Open a support ticket and include what you were doing and the error you saw.',
      'Staff can troubleshoot that in a ticket. Include your Minecraft version and a short description of the issue.']),
  rule('payments', 'payment methods|how can i pay|what payments|paypal|credit card|crypto payments',
    ['Check the official purchase flow at {website_url} for available payment methods.', 'Staff can confirm payment methods in a ticket. Start from {website_url}.', 'See the purchase information on {website_url} for the currently accepted methods.']),
  rule('lifetime', 'lifetime license|is lifetime one time|lifetime plan|lifetime access|lifetime',
    ['See {website_url} for Lifetime access and current pricing.',
      'The Lifetime plan is listed on {website_url}. Check the purchase page for current access.',
      'See the Lifetime listing on {website_url} for the current price and availability.']),
  rule('duration', 'how long is monthly|subscription duration|how long does weekly last|how many days|weekly duration|monthly duration',
    ['Weekly is listed for 7 days and Monthly for 30 days. Your dashboard shows your actual expiration date.',
      'Weekly lasts 7 days and Monthly lasts 30 days. Check Subscription for your expiry.',
      'The website lists 7-day and 30-day plans. Your own expiry is in the dashboard.']),
  rule('refunds', 'refund policy|can i refund|money back|refund|chargeback',
    ['Open a private support ticket so staff can review your purchase and explain the applicable refund terms.',
      'Please ask staff in a private ticket about refunds for your purchase.',
      'Staff can confirm the applicable refund terms in a support ticket.']),
  rule('updates', 'how to update|latest update|latest build|changelog|patch notes|update notes|client update',
    ['Open Updates in the dashboard to see the current release and changelog.',
      'The dashboard’s Updates tab lists the current build and its notes.',
      'Check the Updates tab for verified release information.']),
  rule('modules', 'what modules|module list|client modules|where are settings|module settings|what features',
    ['Open Kaity with Right Shift after authorization to see the modules and their settings.',
      'The in-game menu shows the modules in your build. After authorization, press Right Shift.',
      'Use Right Shift in-game to browse Kaity’s modules once the device is authorized.']),
  rule('compatibility', 'can i use it with|compatible with|does it work with|works with sodium|works with lithium|other mods|mod compatibility',
    ['Kaity targets Minecraft 1.21.11 on Fabric. Open a ticket if you need to confirm compatibility with a specific mod.',
      'Use the supported Fabric profile. Staff can check a specific mod combination in a ticket.',
      'For a mod conflict, send staff the mod names and versions privately. Kaity’s supported base is Fabric 1.21.11.']),
  rule('website', 'official website|website link|site url|kaity website|website|site link',
    ['Kaity’s official website is {website_url}.', 'Here’s the official Kaity site: {website_url}.', 'You can find Kaity at {website_url}.']),
  rule('login', 'cant log in|cannot login|dashboard login|sign in|how to login|no account|create account|sign up',
    ['Open the dashboard from {website_url} and sign in. For account setup or access issues, contact staff privately.',
      'Use the dashboard sign-in page. If you need an account or can’t sign in, open a private ticket.',
      'Go to {website_url} and open the dashboard. Staff handle account access privately.']),
  rule('password', 'forgot password|password reset|reset password|change password|wrong password',
    ['Contact a Kaity administrator privately for password assistance. Never post your password in chat.',
      'Open a private ticket for help getting back into your account.',
      'Staff can help with account recovery privately. Keep your password out of Discord messages.']),
  rule('download-error', 'download failed|download not working|builder error|builder unavailable|invalid jar|jar wont download',
    ['Use a compatible Fabric JAR up to 64 MiB in the Builder. If it fails again, open a ticket with the exact error.',
      'Check that your input is a compatible Fabric JAR and that your license is active. Send the Builder error to staff if it persists.',
      'For a failed build, retry with the original compatible Fabric mod. A support ticket is the best place for the error details.'], true),
  rule('release-status', 'is kaity released|is it out|already released|is kaity out yet|release status|can i buy it now',
    ['Kaity is available at {website_url}.', 'Yes, Kaity is available. Start at {website_url}.', 'Kaity has released. Visit {website_url} for access.'],
    false, ['Kaity hasn’t been released yet. Watch announcements for launch details.', 'Kaity isn’t available for purchase yet. Announcements will have the update.', 'We’ll announce availability in the announcements channel.']),
  rule('trials', 'trial license|free trial|trial key|try before buying|demo license|trial',
    ['Ask staff in a ticket whether any trial licenses are available.',
      'Trial access isn’t listed as a public purchase option. Staff can confirm whether any are available.',
      'For trial eligibility or availability, ask the Kaity team in a support ticket.']),
  rule('tickets', 'open a ticket|open ticket|create ticket|support ticket|where is support|how do i contact staff',
    ['Find the support panel in this server and choose the category that fits your issue.',
      'Use the support panel to open a private ticket with staff.',
      'Open a ticket through the server’s support panel and describe what you need help with.'], true),
  rule('fabric-loader', 'fabric loader version|which loader|what fabric loader|fabric api|need fabric api',
    ['Use Fabric Loader 0.19.2 and Fabric API with Minecraft 1.21.11.',
      'Install Fabric Loader 0.19.2 for Minecraft 1.21.11 and put Fabric API in that profile’s mods folder.',
      'The supported profile uses Minecraft 1.21.11, Fabric Loader 0.19.2, and Fabric API.'], true),
  rule('java', 'java version|which java|need java|java 21|java requirement',
    ['Kaity’s supported Fabric setup requires Java 21.',
      'Set your Minecraft profile to use Java 21.',
      'The dashboard specifies Java 21 for Kaity’s Fabric build.']),
  rule('gui', 'open gui|right shift|open clickgui|gui not opening|menu key',
    ['After device authorization, press Right Shift in-game to open Kaity.',
      'Right Shift opens Kaity after device authorization. Check your dashboard’s HWID status if it doesn’t open.',
      'Once your device is authorized, use Right Shift to open the client menu.'], true),
  rule('builder', 'how does the builder work|bundle builder|multiple jars|nested jar|one jar|kaity builder|is my jar uploaded',
    ['The dashboard Builder creates one installable JAR in your browser. Both mods keep their identities, and your original file stays on your device.',
      'Pick a compatible Fabric mod in the Builder. It packages both identifiable mods locally into one JAR.',
      'The browser Builder creates one JAR. It doesn’t upload your selected mod.'], true),
  rule('registration-code', 'registration code|where is my hwid code|latest log|hwid log|log extractor',
    ['Launch your personalized JAR, then select logs/latest.log in the dashboard’s HWID tab. Confirm the extracted code and your password there.',
      'Find the Kaity code in your profile’s logs/latest.log or use the dashboard’s local extractor. Finish registration in the HWID tab.',
      'The registration code is in logs/latest.log after Minecraft starts with your personalized JAR. Keep the code out of public chat.'], true),
  rule('device-cooldown', 'reset cooldown|hwid cooldown|when can i reset hwid|hwid 7 days',
    ['The dashboard’s HWID tab shows when you can reset your device.',
      'Check Reset cooldown in HWID Management for your account’s eligibility.',
      'Your next eligible reset time is listed on the dashboard’s HWID tab.'], true),
  rule('expiry', 'when does my license expire|license expiry|expiration date|how long left|check subscription',
    ['Open Subscription in the Kaity dashboard to see your status and expiration date.',
      'Your exact license expiry is shown under Subscription after you sign in.',
      'Check Subscription for the license status and expiration tied to your account.'], true),
  rule('profile', 'different launcher|change launcher|prism launcher|different profile|game directory|switch launcher',
    ['Use a compatible Fabric 1.21.11 profile and install the JAR in that profile’s own mods folder.',
      'Check the game directory for the launcher profile you’re using. That profile needs Fabric and the Kaity JAR.',
      'When switching launchers, install the JAR in the new profile’s mods folder and check your device status if authorization fails.']),
  rule('file-safety', 'share my jar|share license|can i give my key|send my jar|share my key',
    ['Keep your personalized JAR and license key private.',
      'Don’t share your personalized JAR or license key. Both are tied to your access.',
      'Keep your JAR and key to yourself. Open a private ticket if you think either was shared.'], true),
];

const corrections: Record<string, string> = {
  pls: 'please', plz: 'please', u: 'you', ur: 'your', hwiid: 'hwid', hwd: 'hwid',
  dowload: 'download', downlaod: 'download', dnload: 'download', dl: 'download', instal: 'install',
  licens: 'license', licence: 'license', pric: 'price', releas: 'release', cuz: 'because',
  wats: 'what', wat: 'what', wht: 'what', vers: 'version', ver: 'version', workin: 'working',
  fbric: 'fabric', dashbord: 'dashboard', redem: 'redeem', relese: 'release',
};
const fuzzyWords = ['download', 'install', 'pricing', 'release', 'fabric', 'license', 'redeem', 'dashboard', 'password', 'subscription', 'lifetime', 'refund', 'minecraft'];

function oneEdit(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) {
    const differences = [...a].map((c, i) => c === b[i] ? -1 : i).filter(i => i >= 0);
    if (differences.length === 1) return true;
    const [i, j] = differences;
    return differences.length === 2 && i !== undefined && j === i + 1 && a[i] === b[j] && a[j] === b[i];
  }
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  let i = 0;
  while (i < short.length && short[i] === long[i]) i++;
  return short.slice(i) === long.slice(i + 1);
}

export function normalize(text: string, fuzzy = false): string {
  return (text.normalize('NFKC').toLowerCase().replace(/[’']/g, '').match(/[a-z0-9]+/g) ?? [])
    .map(word => corrections[word] ?? (fuzzy && word.length >= 5 && !fuzzyWords.includes(word)
      ? fuzzyWords.find(candidate => oneEdit(word, candidate)) ?? word : word)).join(' ');
}

const product = /\bkaity\b/i;
const question = /\?|\b(?:how|what|where|when|which|why|can|could|does|do i|is it|is kaity|i need|wont|not working|failed|not loading|not opening|crashing|help|error|mismatch)\b/;
const productTopic = /\b(?:hwid|license|client|dashboard|builder|fabric|minecraft|lifetime|monthly|weekly|jar|clickgui)\b/;
const sensitive = /\bKAITY(?:-[a-z0-9]{4}){2,4}(?![a-z0-9-])|\b[\da-f]{24,}\b|(?:password|token)\s*[:=]\s*\S/i;

export function isKaityContext(text: string): boolean { return product.test(text); }
export function canInspect(text: string): boolean {
  return Boolean(text.trim()) && text.length <= 700 && !/^\s*[!/$]/.test(text) &&
    !/(https?:\/\/|<(?:@|#)|```|\b(?:wts|wtb|selling|buying)\b)/i.test(text) && !sensitive.test(text);
}

export function matchRules(text: string, rules: readonly ReplyRule[], context = false, previousIds: readonly string[] = []): string[] {
  if (!canInspect(text)) return [];
  const explicit = isKaityContext(text);
  const segments = text.split(/[?!;\n]+|\band\s+(?=(?:how|what|when|where|can|does|is|who|price|pricing|lifetime|hwid|download)\b)/i);
  const found = new Set<string>();
  for (const segment of segments) {
    const normalized = normalize(segment, true);
    if (!normalized) continue;
    const bare = normalized.replace(/^(?:(?:hey|yo|bro|please|also|and) )+/, '')
      .replace(/^kaity /, '').replace(/(?: (?:kaity|it|tho|though|please|bro|thanks))+$/, '');
    const isQuestion = question.test(normalized) || /\?/.test(text);
    let best: { id: string; score: number } | undefined;
    for (const r of rules) {
      if (!explicit && !context && !r.specific) continue;
      for (const trigger of r.triggers) {
        const phrase = normalize(trigger, true);
        const exact = bare === phrase;
        if (!phrase || (!isQuestion && !exact) || !` ${normalized} `.includes(` ${phrase} `)) continue;
        const words = phrase.split(' ').length;
        if (!exact && !r.specific && !explicit && (!productTopic.test(normalized) || words === 1)) continue;
        const score = (exact ? 40 : 0) + words * 8 + phrase.length / 100;
        if (!best || score > best.score) best = { id: r.id, score };
      }
    }
    if (best) found.add(best.id);
    if (found.size === 3) break;
  }
  if (found.size === 0 && context && /^(?:and|what about) (?:a )?(?:new pc|another computer|my other pc)$/.test(normalize(text, true)) &&
      previousIds.includes('hwid') && rules.some(r => r.id === 'hwid')) found.add('hwid');
  return [...found];
}

const gatedAvailability = new Set(['payments', 'lifetime', 'duration', 'trials']);
const unreleasedPurchasing = [
  'Kaity isn’t available for purchase yet. We’ll announce the available plans and purchase details at release.',
  'Purchase options are pending release. Check announcements for the details when they’re confirmed.',
  'We’ll share license and purchase availability in announcements when Kaity releases.',
];

export function renderReply(r: ReplyRule, release: ReleaseSettings, random = Math.random): string {
  const choices = release.released ? r.replies : r.unreleased ?? (gatedAvailability.has(r.id) ? unreleasedPurchasing : r.replies);
  if (release.released && r.id === 'pricing' && !release.pricing) return `See the official website for current Kaity pricing: ${release.website}`;
  return choices[Math.floor(random() * choices.length)]!
    .replace(/\{(website_url|verified_pricing)\}/g, (_, field: string) => field === 'website_url'
      ? release.website : release.released ? release.pricing || 'See the official pricing page for current plans.' : 'Pricing will be announced when confirmed.');
}
