// What every desktop browser is set to before it starts, so that its own offers (translate, save a
// password, sign in, become the default, what is new) never come over the page. Policies go where
// each build reads them, before any profile exists (policies.ts); prefs travel in the session's
// capabilities and reach the builds that ignore a policy folder (an unpacked old release, a policy
// unknown to its version).
import type { Settings } from '../device.ts';

/** Chromium's enterprise policies (Chrome, Edge, Brave, Vivaldi, Opera): each ignores those it does not know. */
export const CHROMIUM_POLICIES = {
	TranslateEnabled: false,
	PasswordManagerEnabled: false,
	PasswordLeakDetectionEnabled: false,
	AutofillAddressEnabled: false,
	AutofillCreditCardEnabled: false,
	DefaultNotificationsSetting: 2,
	BrowserSignin: 0,
	SyncDisabled: true,
	DefaultBrowserSettingEnabled: false,
	MetricsReportingEnabled: false,
	PrivacySandboxPromptEnabled: false,
	PromotionsEnabled: false,
	HideFirstRunExperience: true,
	HubsSidebarEnabled: false,
	ShowRecommendationsEnabled: false,
	PromotionalTabsEnabled: false,
	EdgeShoppingAssistantEnabled: false,
	ShowMicrosoftRewards: false,
	NonRemovableProfileEnabled: false,
	DefaultBrowserSettingsCampaignEnabled: false,
	BraveRewardsDisabled: true,
	BraveWalletDisabled: true,
	BraveVPNDisabled: true,
	TorDisabled: true,
	BraveAIChatEnabled: false
} as const satisfies Record<string, boolean | number>;

/** Firefox's policies.json. */
export const FIREFOX_POLICIES = {
	policies: {
		UserMessaging: {
			WhatsNew: false,
			FeatureRecommendations: false,
			ExtensionRecommendations: false,
			SkipOnboarding: true,
			MoreFromMozilla: false
		},
		DisableTelemetry: true,
		OverrideFirstRunPage: '',
		OverridePostUpdatePage: '',
		PasswordManagerEnabled: false,
		OfferToSaveLogins: false
	}
} as const;

/** Every browser's default font size, in CSS pixels. */
const DEFAULT_FONT_SIZE = 16;
/** Every browser's default monospace font size, in CSS pixels, which follows the default one. */
const DEFAULT_FIXED_FONT_SIZE = 13;

/** What a profile starts with, beyond the popups: the language and the text sizes. */
interface ProfileOptions {
	/** The browser's own language and the languages it asks pages for (`it`). */
	language: string;
	/** The default font size in CSS pixels (Settings.fontSize). */
	fontSize: number;
	/** A factor over it (Settings.textScale): desktops have no text scale of their own. */
	textScale: number;
	/** The minimum font size in CSS pixels; 0: none (Settings.minimumFontSize). */
	minimumFontSize: number;
}

/** The default font size the settings give, in whole CSS pixels (browsers keep integers). */
export function effectiveFontSize({
	fontSize,
	textScale
}: Pick<ProfileOptions, 'fontSize' | 'textScale'>): number {
	return Math.max(1, Math.round(fontSize * textScale));
}

/** The monospace size that goes with a default size, as browsers scale them together. */
export function fixedFontSize(standard: number): number {
	return Math.max(1, Math.round((standard * DEFAULT_FIXED_FONT_SIZE) / DEFAULT_FONT_SIZE));
}

/**
 * Chromium prefs (`goog:chromeOptions.prefs`): chromedriver nests the dotted names itself. Every
 * size is written, 0 included, so that a profile kept across a relaunch takes the new values.
 */
export function chromiumPrefs(options: ProfileOptions) {
	const { language, minimumFontSize } = options;
	const standard = effectiveFontSize(options);
	const fonts: Record<string, number> = {
		'webkit.webprefs.default_font_size': standard,
		'webkit.webprefs.default_fixed_font_size': fixedFontSize(standard),
		'webkit.webprefs.minimum_font_size': minimumFontSize,
		'webkit.webprefs.minimum_logical_font_size': minimumFontSize
	};
	return {
		credentials_enable_service: false,
		'profile.password_manager_enabled': false,
		'profile.password_manager_leak_detection': false,
		'autofill.profile_enabled': false,
		'autofill.credit_card_enabled': false,
		'translate.enabled': false,
		translate_blocked_languages: [language, 'it', 'en'].filter((l, i, all) => all.indexOf(l) === i),
		'profile.default_content_setting_values.notifications': 2,
		'intl.accept_languages': language,
		...fonts
	};
}

/** Firefox prefs (`moz:firefoxOptions.prefs`): the popups, the language and the text sizes. */
export function firefoxPrefs(options: ProfileOptions) {
	const { language, minimumFontSize } = options;
	const standard = effectiveFontSize(options);
	const prefs: Record<string, string | number | boolean> = {
		'signon.rememberSignons': false,
		'signon.autofillForms': false,
		'signon.generation.enabled': false,
		'extensions.formautofill.addresses.enabled': false,
		'extensions.formautofill.creditCards.enabled': false,
		'browser.translations.enable': false,
		'browser.translations.automaticallyPopup': false,
		'permissions.default.desktop-notification': 2,
		'browser.aboutwelcome.enabled': false,
		// "Welcome to Firefox", its terms of use, lay over the page of each new start of one Windows job (CI run
		// 53017330283). What Mozilla turns on from afar goes before these prefs, and differs from profile to profile:
		// its rollout of 18 December 2026 turned the welcome on again with `preonboarding` off. So none is taken.
		'browser.preonboarding.enabled': false,
		'termsofuse.bypassNotification': true,
		'nimbus.rollouts.enabled': false,
		'app.shield.optoutstudies.enabled': false,
		'browser.ml.chat.enabled': false,
		'intl.accept_languages': language,
		// The page is Italian or English: both are western text for Firefox's font settings.
		'font.size.variable.x-western': standard,
		'font.size.variable.x-unicode': standard,
		'font.size.monospace.x-western': fixedFontSize(standard),
		'font.size.monospace.x-unicode': fixedFontSize(standard),
		'font.minimum-size.x-western': minimumFontSize,
		'font.minimum-size.x-unicode': minimumFontSize
	};
	return prefs;
}

/**
 * Firefox prefs for the settings a session cannot change through BiDi (Firefox before 128, or a
 * command its version lacks). Firefox reads them at start, so applying one relaunches the browser.
 */
export function firefoxSettingPrefs(
	settings: Pick<Settings, 'colorScheme' | 'reducedMotion' | 'forcedColors' | 'pointer'>
): Record<string, number> {
	// Pointer capabilities: 1 coarse, 2 fine, 4 hover.
	const pointer = settings.pointer === 'coarse' ? 1 : 2 | 4;
	return {
		// 0 dark, 1 light: what pages see, whatever the system's theme.
		'layout.css.prefers-color-scheme.content-override': settings.colorScheme === 'dark' ? 0 : 1,
		'ui.prefersReducedMotion': settings.reducedMotion ? 1 : 0,
		// 2: always use the system's colours, as forced colours do.
		'browser.display.document_color_use': settings.forcedColors ? 2 : 0,
		'ui.primaryPointerCapabilities': pointer,
		'ui.allPointerCapabilities': pointer
	};
}
