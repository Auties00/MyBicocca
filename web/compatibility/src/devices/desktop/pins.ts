// What Windows provisioning downloads to give a hosted runner a display larger than its own, pinned
// by SHA-256 (provision.ts' virtual display): the Virtual Display Driver (VirtualDrivers, signed, an
// IddCx driver), nefcon to create its device node and install it, and the driver's settings file,
// whose list of resolutions provisioning replaces. `pins.ts check` checks that each address still
// serves; a new version is adopted by hand, with its hash, after a CI run proves it.

export interface WindowsPin {
	url: string;
	sha256: string;
}

/** The architectures of the hosted Windows runners, as nefcon and the driver name their builds. */
export type WindowsArch = 'x64' | 'ARM64';

const DRIVER = 'https://github.com/VirtualDrivers/Virtual-Display-Driver/releases/download/26.12.3';

export const VIRTUAL_DISPLAY = {
	/** Both architectures' builds, in folders named after them. */
	nefcon: {
		url: 'https://github.com/nefarius/nefcon/releases/download/v1.14.0/nefcon_v1.14.0.zip',
		sha256: 'a15557da24a9efca203158de3b43b0eaf982db231f0194031f1ed428bc13e669'
	},
	/** MttVDD.inf, .cat and .dll. */
	driver: {
		x64: {
			url: `${DRIVER}/VirtualDisplayDriver-x64.Driver.Only.zip`,
			sha256: '9238068c6288e05445381e7bfb111d71e1a554d44f5f9293d5156d181c83c066'
		},
		ARM64: {
			url: `${DRIVER}/VirtualDisplayDriver-ARM64.Driver.Only.zip`,
			sha256: '7cab01391c58219fd37d04d01114a1f9b55241c321b3b0b074ffbaa3868c2274'
		}
	},
	/** The driver's settings, at a commit of its repository: provisioning replaces their resolutions. */
	settings: {
		url: 'https://raw.githubusercontent.com/VirtualDrivers/Virtual-Display-Driver/dc71c439285e29959c10c7597387a713bebdb42d/Virtual%20Display%20Driver%20(HDR)/vdd_settings.xml',
		sha256: '313549bcf39444bd44aa67f3c414925bfd35641e9c29b4e7cbf1dc165d53a088'
	}
} as const satisfies {
	nefcon: WindowsPin;
	driver: Record<WindowsArch, WindowsPin>;
	settings: WindowsPin;
};
