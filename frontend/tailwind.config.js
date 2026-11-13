/** @type {import('tailwindcss').Config} */
module.exports = {
	darkMode: ["class"],
	content: [
		"./src/**/*.{js,jsx,ts,tsx}",
		"./public/index.html"
	],
	theme: {
		extend: {
			// Typography: Inter Tight UI, JetBrains Mono for figures and meta
			fontFamily: {
				sans: ['Inter Tight', 'Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
				heading: ['Inter Tight', 'Inter', 'system-ui', 'sans-serif'],
				display: ['Inter Tight', 'Inter', 'system-ui', 'sans-serif'],
				serif: ['Inter Tight', 'Inter', 'system-ui', 'sans-serif'],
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
				'card': '14px',
				'card-lg': '16px',
			},
			boxShadow: {
				'card': '0 1px 3px 0 rgba(60,40,20,0.06), 0 1px 2px -1px rgba(60,40,20,0.04)',
				'card-hover': '0 4px 12px 0 rgba(60,40,20,0.08), 0 2px 4px -1px rgba(60,40,20,0.05)',
				'card-lg': '0 8px 24px 0 rgba(60,40,20,0.08), 0 3px 8px -2px rgba(60,40,20,0.05)',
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