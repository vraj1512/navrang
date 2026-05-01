/** @type {import('tailwindcss').Config} */
module.exports = {
	darkMode: ["class"],
	content: [
		"./src/**/*.{js,jsx,ts,tsx}",
		"./public/index.html"
	],
	theme: {
		extend: {
			// 📝 Phase 1: Typography System
			fontFamily: {
				sans: ['Inter Tight', 'Space Grotesk', 'Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
				heading: ['Inter Tight', 'Space Grotesk', 'Poppins', 'Inter', 'sans-serif'],
				display: ['Cormorant Garamond', 'Space Grotesk', 'Playfair Display', 'serif'],
				serif: ['Cormorant Garamond', 'serif'],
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
				'card': '0 1px 3px 0 rgba(0,0,0,0.07), 0 1px 2px -1px rgba(0,0,0,0.04)',
				'card-hover': '0 4px 12px 0 rgba(0,0,0,0.10), 0 2px 4px -1px rgba(0,0,0,0.06)',
				'card-lg': '0 8px 24px 0 rgba(0,0,0,0.10), 0 3px 8px -2px rgba(0,0,0,0.06)',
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
				// ─── Navrang Brand Tokens ───────────────────────────────────
				brand: {
					primary: '#059669', // Green - POS header, CTAs
					primaryLight: '#d1fae5', // Emerald-100
					primaryDark: '#047857', // Emerald-700
					sidebar: '#1E293B', // Slate-800 - Nav sidebar
					sidebarLight: '#334155', // Slate-700
					amber: '#D97706', // Amber-600 - Gold screens
					amberLight: '#FEF3C7', // Amber-100
					appBg: '#FAFBFC', // Page background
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
		// Dashboard KPI cards use dynamic class construction like `bg-${k.tone}-50`
		'bg-emerald-50', 'bg-blue-50', 'bg-amber-50', 'bg-purple-50',
		'border-emerald-200', 'border-blue-200', 'border-amber-200', 'border-purple-200',
		'text-emerald-600', 'text-blue-600', 'text-amber-600', 'text-purple-600',
		'text-emerald-400', 'text-blue-400', 'text-amber-400', 'text-purple-400',
		'bg-emerald-500/10', 'bg-blue-500/10', 'bg-amber-500/10', 'bg-purple-500/10',
		'border-emerald-500/30', 'border-blue-500/30', 'border-amber-500/30', 'border-purple-500/30',
	],
	plugins: [require("tailwindcss-animate")],
};