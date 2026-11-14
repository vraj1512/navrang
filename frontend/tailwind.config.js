/** @type {import('tailwindcss').Config} */
module.exports = {
	darkMode: ["class"],
	content: [
		"./src/**/*.{js,jsx,ts,tsx}",
		"./public/index.html"
	],
	theme: {
		extend: {
			// Typography: Inter Tight UI, Fraunces serif for display moments, JetBrains Mono for figures
			fontFamily: {
				sans: ['Inter Tight', 'Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
				heading: ['Inter Tight', 'Inter', 'system-ui', 'sans-serif'],
				display: ['Fraunces', 'Georgia', 'Times New Roman', 'serif'],
				serif: ['Fraunces', 'Georgia', 'Times New Roman', 'serif'],
				mono: ['JetBrains Mono', 'ui-monospace', 'monospace']
			},
			fontSize: {
				'xs': '0.75rem',    // 12px
				'sm': '0.875rem',   // 14px
				'base': '1rem',     // 16px
				'lg': '1.125rem',   // 18px
				'xl': '1.25rem',    // 20px
				'2xl': '1.5rem',    // 24px
				'3xl': '1.875rem',  // 30px
				'4xl': '2rem',      // 32px
				'5xl': '2.5rem',    // 40px
				'6xl': '3rem'       // 48px
			},
			borderRadius: {
				lg: 'var(--radius)',
				md: 'calc(var(--radius) - 2px)',
				sm: 'calc(var(--radius) - 4px)',
				// One card system: Command Center panels / Directory surfaces.
				'card': '18px',
				'card-lg': '22px',
			},
			boxShadow: {
				// Warm shadows only — the Directory/Counter card lift.
				'card': '0 6px 20px 0 rgba(60,40,20,0.06)',
				'card-hover': '0 10px 28px 0 rgba(60,40,20,0.10), 0 3px 8px -2px rgba(60,40,20,0.06)',
				'card-lg': '0 14px 34px 0 rgba(60,40,20,0.10), 0 4px 12px -2px rgba(60,40,20,0.06)',
				'wine': '0 14px 34px rgba(92,14,27,0.26)',
			},
			colors: {
				background: 'hsl(var(--background))',
				foreground: 'hsl(var(--foreground))',
				card: {
					DEFAULT: 'hsl(var(--card))',
					foreground: 'hsl(var(--card-foreground))'
				},
				popover: {
					DEFAULT: 'hsl(var(--popover))',
					foreground: 'hsl(var(--popover-foreground))'
				},
				primary: {
					DEFAULT: 'hsl(var(--primary))',
					foreground: 'hsl(var(--primary-foreground))'
				},
				secondary: {
					DEFAULT: 'hsl(var(--secondary))',
					foreground: 'hsl(var(--secondary-foreground))'
				},
				muted: {
					DEFAULT: 'hsl(var(--muted))',
					foreground: 'hsl(var(--muted-foreground))'
				},
				accent: {
					DEFAULT: 'hsl(var(--accent))',
					foreground: 'hsl(var(--accent-foreground))'
				},
				destructive: {
					DEFAULT: 'hsl(var(--destructive))',
					foreground: 'hsl(var(--destructive-foreground))'
				},
				success: {
					DEFAULT: 'hsl(var(--success))',
					foreground: 'hsl(var(--success-foreground))'
				},
				warning: {
					DEFAULT: 'hsl(var(--warning))',
					foreground: 'hsl(var(--warning-foreground))'
				},
				info: {
					DEFAULT: 'hsl(var(--info))',
					foreground: 'hsl(var(--info-foreground))'
				},
				border: 'hsl(var(--border))',
				input: 'hsl(var(--input))',
				ring: 'hsl(var(--ring))',
				chart: {
					'1': 'hsl(var(--chart-1))',
					'2': 'hsl(var(--chart-2))',
					'3': 'hsl(var(--chart-3))',
					'4': 'hsl(var(--chart-4))',
					'5': 'hsl(var(--chart-5))'
				},
				// ─── One warm ramp: every legacy neutral/semantic hue resolves here ───
				// stone = warm ink/paper ramp (light steps = paper, dark steps = ink).
				stone: {
					50: '#FBF8F1', 100: '#F1ECE3', 200: '#E7DCC6', 300: '#D9C9A8',
					400: '#9A8674', 500: '#8A7565', 600: '#5C4A3F', 700: '#3A2E26',
					800: '#2A231D', 900: '#1F1612', 950: '#181310',
				},
				// Legacy hue names alias into the boutique palette so no page can
				// render outside the Command Center world.
				gray: { 50: '#FBF8F1', 100: '#F1ECE3', 200: '#E7DCC6', 300: '#D9C9A8', 400: '#9A8674', 500: '#8A7565', 600: '#5C4A3F', 700: '#3A2E26', 800: '#2A231D', 900: '#1F1612', 950: '#181310' },
				slate: { 50: '#FBF8F1', 100: '#F1ECE3', 200: '#E7DCC6', 300: '#D9C9A8', 400: '#9A8674', 500: '#8A7565', 600: '#5C4A3F', 700: '#3A2E26', 800: '#2A231D', 900: '#1F1612', 950: '#181310' },
				zinc: { 50: '#FBF8F1', 100: '#F1ECE3', 200: '#E7DCC6', 300: '#D9C9A8', 400: '#9A8674', 500: '#8A7565', 600: '#5C4A3F', 700: '#3A2E26', 800: '#2A231D', 900: '#1F1612', 950: '#181310' },
				neutral: { 50: '#FBF8F1', 100: '#F1ECE3', 200: '#E7DCC6', 300: '#D9C9A8', 400: '#9A8674', 500: '#8A7565', 600: '#5C4A3F', 700: '#3A2E26', 800: '#2A231D', 900: '#1F1612', 950: '#181310' },
				// wine family (blue/indigo/violet/purple/sky/cyan all read as house wine)
				blue: { 50: '#F8F1F2', 100: '#F1E4E6', 200: '#E3C3C8', 300: '#C98F98', 400: '#9B2C3D', 500: '#7A1F2E', 600: '#5C0E1B', 700: '#4A0B16', 800: '#3A0912', 900: '#2E070E', 950: '#220509' },
				indigo: { 50: '#F8F1F2', 100: '#F1E4E6', 200: '#E3C3C8', 300: '#C98F98', 400: '#9B2C3D', 500: '#7A1F2E', 600: '#5C0E1B', 700: '#4A0B16', 800: '#3A0912', 900: '#2E070E', 950: '#220509' },
				violet: { 50: '#F8F1F2', 100: '#F1E4E6', 200: '#E3C3C8', 300: '#C98F98', 400: '#9B2C3D', 500: '#7A1F2E', 600: '#5C0E1B', 700: '#4A0B16', 800: '#3A0912', 900: '#2E070E', 950: '#220509' },
				purple: { 50: '#F8F1F2', 100: '#F1E4E6', 200: '#E3C3C8', 300: '#C98F98', 400: '#9B2C3D', 500: '#7A1F2E', 600: '#5C0E1B', 700: '#4A0B16', 800: '#3A0912', 900: '#2E070E', 950: '#220509' },
				sky: { 50: '#F8F1F2', 100: '#F1E4E6', 200: '#E3C3C8', 300: '#C98F98', 400: '#9B2C3D', 500: '#7A1F2E', 600: '#5C0E1B', 700: '#4A0B16', 800: '#3A0912', 900: '#2E070E', 950: '#220509' },
				cyan: { 50: '#F8F1F2', 100: '#F1E4E6', 200: '#E3C3C8', 300: '#C98F98', 400: '#9B2C3D', 500: '#7A1F2E', 600: '#5C0E1B', 700: '#4A0B16', 800: '#3A0912', 900: '#2E070E', 950: '#220509' },
				// gold family (amber/yellow/orange = the one accent)
				amber: { 50: '#FBF3E2', 100: '#F5EEDC', 200: '#E9D9B4', 300: '#D8BB7B', 400: '#C89B4B', 500: '#B58A3A', 600: '#9C7530', 700: '#7A591D', 800: '#5C4315', 900: '#4A3610', 950: '#33250B' },
				yellow: { 50: '#FBF3E2', 100: '#F5EEDC', 200: '#E9D9B4', 300: '#D8BB7B', 400: '#C89B4B', 500: '#B58A3A', 600: '#9C7530', 700: '#7A591D', 800: '#5C4315', 900: '#4A3610', 950: '#33250B' },
				orange: { 50: '#FBF3E2', 100: '#F5EEDC', 200: '#E9D9B4', 300: '#D8BB7B', 400: '#C89B4B', 500: '#B58A3A', 600: '#9C7530', 700: '#7A591D', 800: '#5C4315', 900: '#4A3610', 950: '#33250B' },
				// paid green (emerald/green/teal/lime)
				emerald: { 50: '#EEF6F1', 100: '#E4EFE8', 200: '#C2DECD', 300: '#8FC4A6', 400: '#4E9A6E', 500: '#2E7D4F', 600: '#1F6A3F', 700: '#185432', 800: '#123F26', 900: '#0C2E1B', 950: '#072013' },
				green: { 50: '#EEF6F1', 100: '#E4EFE8', 200: '#C2DECD', 300: '#8FC4A6', 400: '#4E9A6E', 500: '#2E7D4F', 600: '#1F6A3F', 700: '#185432', 800: '#123F26', 900: '#0C2E1B', 950: '#072013' },
				teal: { 50: '#EEF6F1', 100: '#E4EFE8', 200: '#C2DECD', 300: '#8FC4A6', 400: '#4E9A6E', 500: '#2E7D4F', 600: '#1F6A3F', 700: '#185432', 800: '#123F26', 900: '#0C2E1B', 950: '#072013' },
				lime: { 50: '#EEF6F1', 100: '#E4EFE8', 200: '#C2DECD', 300: '#8FC4A6', 400: '#4E9A6E', 500: '#2E7D4F', 600: '#1F6A3F', 700: '#185432', 800: '#123F26', 900: '#0C2E1B', 950: '#072013' },
				// owed red (red/rose/pink/fuchsia)
				red: { 50: '#FBF1F1', 100: '#F6E4E4', 200: '#EBC8C8', 300: '#D99A9A', 400: '#C05E5E', 500: '#A83232', 600: '#8A1414', 700: '#701010', 800: '#560C0C', 900: '#400909', 950: '#2D0606' },
				rose: { 50: '#FBF1F1', 100: '#F6E4E4', 200: '#EBC8C8', 300: '#D99A9A', 400: '#C05E5E', 500: '#A83232', 600: '#8A1414', 700: '#701010', 800: '#560C0C', 900: '#400909', 950: '#2D0606' },
				pink: { 50: '#FBF1F1', 100: '#F6E4E4', 200: '#EBC8C8', 300: '#D99A9A', 400: '#C05E5E', 500: '#A83232', 600: '#8A1414', 700: '#701010', 800: '#560C0C', 900: '#400909', 950: '#2D0606' },
				fuchsia: { 50: '#F8F1F2', 100: '#F1E4E6', 200: '#E3C3C8', 300: '#C98F98', 400: '#9B2C3D', 500: '#7A1F2E', 600: '#5C0E1B', 700: '#4A0B16', 800: '#3A0912', 900: '#2E070E', 950: '#220509' },
				// ─── Navrang Brand Tokens (warm paper world) ────────────────
				brand: {
					primary: '#5C0E1B', // Wine — primary actions
					primaryLight: '#F1ECE3', // Sunken paper
					primaryDark: '#7A1F2E', // Wine hover
					sidebar: '#FFFFFF', // Sidebar surface
					sidebarLight: '#FBF8F1', // Sidebar hover
					amber: '#B58A3A', // Gold — the one accent
					amberLight: '#E9D9B4', // Gold tint fill
					appBg: '#F7F4EF', // Page background
				},
			},
			keyframes: {
				'accordion-down': {
					from: {
						height: '0'
					},
					to: {
						height: 'var(--radix-accordion-content-height)'
					}
				},
				'accordion-up': {
					from: {
						height: 'var(--radix-accordion-content-height)'
					},
					to: {
						height: '0'
					}
				},
				'fade-in': {
					from: {
						opacity: '0',
						transform: 'translateY(10px)'
					},
					to: {
						opacity: '1',
						transform: 'translateY(0)'
					}
				},
				'slide-in-right': {
					from: {
						transform: 'translateX(100%)'
					},
					to: {
						transform: 'translateX(0)'
					}
				}
			},
			animation: {
				'accordion-down': 'accordion-down 0.2s ease-out',
				'accordion-up': 'accordion-up 0.2s ease-out',
				'fade-in': 'fade-in 0.3s ease-out',
				'slide-in-right': 'slide-in-right 0.3s ease-out'
			}
		}
	},
	safelist: [
		// UserManagement constructs `border-${color}-400 bg-${color}-50` dynamically.
		'border-emerald-400', 'border-blue-400', 'border-amber-400', 'border-purple-400',
		'bg-emerald-50', 'bg-blue-50', 'bg-amber-50', 'bg-purple-50',
		'dark:bg-emerald-900/20', 'dark:bg-blue-900/20', 'dark:bg-amber-900/20', 'dark:bg-purple-900/20',
		'dark:border-emerald-600', 'dark:border-blue-600', 'dark:border-amber-600', 'dark:border-purple-600',
	],
	plugins: [require("tailwindcss-animate")],
};