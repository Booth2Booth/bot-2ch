import { definePreset, type Preset } from '@pandacss/dev';

// Hosts of the marching-ants ring: a keyboard-focused element, or a react-aria wrapper marked with data-focus-visible.
const RING_HOST = ':is(:focus-visible, [data-focus-visible])';
const RING_BOX = ':not(input, textarea, select, video, canvas, img)';
const TEXT_ENTRY = 'input:is(:not([type]), [type="text"], [type="search"], [type="email"], [type="url"], [type="tel"], [type="password"], [type="number"]), textarea, select';
const POINTER_MODALITY = 'html[data-input-modality="pointer"]';
// Utilities sit in a later layer than globalCss, so the pointer gate has to be part of the utility's own selector.
const KEYBOARD_ONLY = ':where(html:not([data-input-modality="pointer"]))';
const RING_COLOR = {
  accent: 'var(--colors-accent-base)',
  onAccent: 'var(--colors-text-on-accent)',
} as const;
const twoToneRing = (inset: string) =>
  ({
    content: '""',
    position: 'absolute',
    inset,
    pointerEvents: 'none',
    borderRadius: 'inherit',
    border: '1px solid var(--colors-bg-canvas)',
    boxShadow: 'inset 0 0 0 2px var(--colors-text-primary)',
    backgroundImage: 'none',
    animation: 'none',
  }) as const;

export const botUiPreset: Preset = definePreset({
  name: 'bot-2ch-ui',

  // Design-system rules shared by every screen (dark only).
  globalCss: {
    // naporin0624/ui's 15px, as a share of the browser's 16px: a reader who set a larger font size still gets a larger one.
    html: { fontSize: '93.75%', lineHeight: '1.6' },
    // Elements that cannot host ::after (replaced / form controls) keep a static dashed outline.
    '*:focus-visible': {
      outlineStyle: 'dashed',
      outlineWidth: '2px',
      outlineColor: 'accent.base',
      outlineOffset: '3px',
    },
    // Marching-ants ring. Lives in the base layer, so any utility / inline `position` wins over `relative`.
    [`*${RING_HOST}${RING_BOX}`]: {
      outlineStyle: 'none',
      position: 'relative',
    },
    [`*${RING_HOST}${RING_BOX}::after`]: {
      content: '""',
      position: 'absolute',
      inset: '-3px',
      pointerEvents: 'none',
      backgroundImage:
        'repeating-linear-gradient(90deg, var(--colors-accent-base) 0 4px, transparent 4px 8px), repeating-linear-gradient(90deg, var(--colors-accent-base) 0 4px, transparent 4px 8px), repeating-linear-gradient(0deg, var(--colors-accent-base) 0 4px, transparent 4px 8px), repeating-linear-gradient(0deg, var(--colors-accent-base) 0 4px, transparent 4px 8px)',
      backgroundSize: '8px 2px, 8px 2px, 2px 8px, 2px 8px',
      backgroundPosition: '0 0, 0 100%, 0 0, 100% 0',
      backgroundRepeat: 'repeat-x, repeat-x, repeat-y, repeat-y',
      animation: 'marchingAnts 0.6s linear infinite',
    },
    '@media (prefers-reduced-motion: reduce)': {
      [`*${RING_HOST}${RING_BOX}::after`]: { animation: 'none' },
    },
    // Focus that came from the mouse shows no ring (text-entry controls keep theirs).
    [`${POINTER_MODALITY} *${RING_HOST}${RING_BOX}::after`]: { content: 'none' },
    [`${POINTER_MODALITY} *${RING_HOST}:is(input, select, video, canvas, img):not(${TEXT_ENTRY})`]: { outlineStyle: 'none' },
  },

  conditions: { extend: { finePointer: '@media (pointer: fine)' } },

  // Theme customization with design system tokens
  // `ringInset` swaps the global outer ring for an inside one (controls in an overflow:hidden box).
  // `twoTone*` is a dark + light pair for thumbnail / swatch fills; `Inside` sits 2px in, clear of the control's
  // inner selection outline. `field` is for text inputs and, unlike the rest, is not hidden by pointer modality.
  // `touchReach` lets a finger press a small control up to that far over and under its box, as far as the 44px target
  // needs; give it no more than the free space there. It takes `::before`, as `::after` is the focus ring.
  utilities: {
    extend: {
      touchReach: {
        className: 'touch-reach',
        values: 'spacing',
        transform: (value: string) => ({
          position: 'relative',
          '@media (pointer: coarse)': {
            '&::before': {
              content: '""',
              position: 'absolute',
              insetInline: '0',
              insetBlock: `max(calc(${value} * -1), min(0px, (100% - var(--sizes-tap)) / 2))`,
            },
          },
        }),
      },
      ringInset: {
        className: 'ring-inset',
        values: ['accent', 'onAccent', 'twoTone', 'twoToneInside', 'field'],
        transform: (value: 'accent' | 'onAccent' | 'twoTone' | 'twoToneInside' | 'field') => {
          const host = value === 'field' ? `&&${RING_HOST}` : `${KEYBOARD_ONLY} &&${RING_HOST}`;
          switch (value) {
            case 'twoTone':
              return { [`${host}::after`]: twoToneRing('0') };
            case 'twoToneInside':
              return { [`${host}::after`]: twoToneRing('2px') };
            default:
              return {
                [host]: { outline: `2px solid ${RING_COLOR[value === 'field' ? 'accent' : value]}`, outlineOffset: '-2px' },
                [`${host}::after`]: { content: 'none' },
              };
          }
        },
      },
    },
  },

  theme: {
    tokens: {
      // The stacking order. react-aria's Popover and Tooltip set an inline z-index of 100000, above all of these.
      zIndex: {
        base: { value: 0 },
        sticky: { value: 10 },
        toast: { value: 50 },
        popover: { value: 100 },
        modal: { value: 200 },
        modalContent: { value: 201 },
      },
      sizes: {
        full: { value: '100%' },
        screenW: { value: '100vw' },
        screenH: { value: '100vh' },
        messageLog: { value: '300px' },
        // Theme toggle
        themeToggle: { value: '2.5rem' },
        // Layout dimensions
        sidebarWidth: { value: '64px' },
        bottomBarHeight: { value: '48px' },
        // Control heights are px, so the 15px root does not shrink them. A dense control, and the smallest target (WCAG 2.5.8).
        targetMin: { value: '24px' },
        // Drawn box of an icon button in a header or toolbar.
        gridButton: { value: '28px' },
        // What a finger should reach of a control, drawn or not (see touchReach).
        tap: { value: '44px' },
        // Overlay / popup extents.
        dialogWidth: { value: '240px' },
        menuMinWidth: { value: '120px' },
        popoverMaxHeight: { value: '16rem' },
        fieldMinWidth: { value: '4rem' },
        // Readable line length of a post body.
        postMeasure: { value: '72ch' },
        // Width of the BBS page column.
        pageMax: { value: '60rem' },
      },
      spacing: {
        0: { value: '0' },
        1: { value: '0.25rem' },
        2: { value: '0.5rem' },
        3: { value: '0.75rem' },
        4: { value: '1rem' },
        5: { value: '1.5rem' },
        6: { value: '2rem' },
        8: { value: '3rem' },
      },
      radii: {
        none: { value: '0' },
        // Square corners everywhere (design system); `full` is the only round shape.
        sm: { value: '0' },
        md: { value: '0' },
        lg: { value: '0' },
        full: { value: '9999px' },
      },
      fonts: {
        sans: {
          value: '"LINE Seed JP", system-ui, -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif',
        },
        mono: {
          value: '"LINE Seed JP", system-ui, -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif',
        },
        // ASCII / Shift_JIS art in posts is drawn for the MS P Gothic metrics; Mona fonts match them.
        aa: {
          value: '"Mona", "IPAMonaPGothic", "MS PGothic", "ＭＳ Ｐゴシック", sans-serif',
        },
        code: {
          value: 'ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace',
        },
      },
      lineHeights: {
        post: { value: '1.75' },
        tight: { value: '1.3' },
      },
      fontSizes: {
        // `2xs` and `xs` are semantic: they are larger under a finger.
        sm: { value: '0.8125rem' },
        base: { value: '0.9375rem' },
        lg: { value: '1.125rem' },
        xl: { value: '1.5rem' },
      },
      fontWeights: {
        normal: { value: '400' },
        // Only 400 / 700 / 800 faces load: 500 resolves to 400 and 600 to 700.
        medium: { value: '400' },
        semibold: { value: '700' },
      },
      durations: {
        fast: { value: '100ms' },
        normal: { value: '200ms' },
        slow: { value: '300ms' },
        // Stepped "snap" motion.
        snap: { value: '180ms' },
      },
      easings: {
        out: { value: 'cubic-bezier(0.16, 1, 0.3, 1)' },
        inOut: { value: 'cubic-bezier(0.4, 0, 0.2, 1)' },
        // Stepped easing — pairs with the `snap` duration.
        stepSnap: { value: 'steps(3, end)' },
      },
      animations: {
        borderBlink: { value: 'borderBlink 0.5s ease-in-out infinite' },
        pulse: { value: 'pulse 2s ease-in-out infinite' },
        loading: { value: 'pulse 1.6s cubic-bezier(0.76, 0, 0.24, 1) infinite' },
      },
      colors: {
        transparent: { value: 'transparent' },
      },
    },
    semanticTokens: {
      fontSizes: {
        // naporin0624/ui's 9.4px and 10.3px are too small to read on a phone: `sm` (12.2px) there.
        '2xs': { value: { base: '{fontSizes.sm}', _finePointer: '0.625rem' } },
        xs: { value: { base: '{fontSizes.sm}', _finePointer: '0.6875rem' } },
      },
      sizes: {
        // Least height of a link that is a whole row of a list (threads, boards): the rows touch, so none can reach past its own.
        listRow: { value: { base: '{sizes.tap}', _finePointer: '2rem' } },
        // Frame of a button that floats over the page; what else floats beside it measures from this.
        floatingButton: { value: { base: '36px', _finePointer: '{sizes.gridButton}' } },
      },
      colors: {
        bg: {
          canvas: {
            value: 'oklch(0.180 0 0)',
          },
          surface: {
            value: 'oklch(0.225 0 0)',
          },
          elevated: {
            value: 'oklch(0.270 0 0)',
          },
          // Inset well (seek track, etc.), darker than the canvas. Hover surfaces use `muted` / `hover`.
          subtle: {
            value: 'oklch(0.150 0 0)',
          },
          muted: {
            value: 'oklch(0.300 0 0)',
          },
          // One step above `muted`, for a hover on a control that already sits on `muted`.
          hover: {
            value: 'oklch(0.340 0 0)',
          },
          // Behind a dialog.
          scrim: {
            value: 'oklch(0 0 0 / 0.6)',
          },
        },
        border: {
          subtle: {
            value: 'oklch(0.380 0 0)',
          },
          default: {
            value: 'oklch(0.520 0 0)',
          },
          emphasis: {
            value: 'oklch(0.620 0 0)',
          },
        },
        // Transparency checkerboard squares: must read against each other (3.44:1, WCAG 3:1),
        // which the `bg` family does not (its closest pair is 1.11:1).
        checker: {
          light: {
            value: 'oklch(0.56 0.014 260)',
          },
          dark: {
            value: 'oklch(0.25 0.014 260)',
          },
        },
        text: {
          primary: {
            value: 'oklch(0.952 0.004 265)',
          },
          secondary: {
            value: 'oklch(0.845 0.008 265)',
          },
          tertiary: {
            value: 'oklch(0.710 0.013 265)',
          },
          muted: {
            value: 'oklch(0.710 0.013 265)',
          },
          onAccent: {
            value: 'oklch(0.180 0 0)',
          },
          onState: {
            value: 'oklch(0.180 0 0)',
          },
          onDanger: {
            value: 'oklch(0.952 0.004 265)',
          },
        },
        accent: {
          subtle: {
            value: 'oklch(0.22 0.03 250)',
          },
          muted: {
            value: 'oklch(0.30 0.06 250)',
          },
          base: {
            value: 'oklch(0.700 0.235 260)',
          },
          // Fill of an accent-filled control on hover (DS neon-blue-hover); text.onAccent stays legible.
          solidHover: {
            value: 'oklch(0.650 0.235 260)',
          },
          emphasis: {
            value: 'oklch(0.700 0.235 260)',
          },
        },
        state: {
          on: {
            value: 'oklch(0.75 0.15 155)',
          },
          onSubtle: {
            value: 'oklch(0.40 0.08 155)',
          },
          off: {
            value: 'oklch(0.520 0 0)',
          },
        },
        danger: {
          base: {
            value: 'oklch(0.710 0.165 25)',
          },
          solid: {
            value: 'oklch(0.520 0.200 25)',
          },
          subtle: {
            value: 'oklch(0.22 0.04 25)',
          },
        },
        // Chart series. Each is 3:1 (WCAG non-text) on bg.canvas / surface / elevated and at least 0.1 ΔEok from every other (preset.test.ts).
        // Colour never carries a series alone: the legend names it and the table lists its values.
        chart: {
          series: {
            1: { value: 'oklch(0.72 0.14 255)' },
            2: { value: 'oklch(0.76 0.15 55)' },
            3: { value: 'oklch(0.78 0.15 150)' },
            4: { value: 'oklch(0.84 0.14 100)' },
            5: { value: 'oklch(0.70 0.16 320)' },
            6: { value: 'oklch(0.80 0.11 200)' },
            7: { value: 'oklch(0.70 0.17 20)' },
            8: { value: 'oklch(0.68 0.04 265)' },
          },
          // Heatmap shades, lowest to highest: text.primary is AA on 1-3 and text.onAccent on 4-5.
          heat: {
            1: { value: 'oklch(0.31 0.05 255)' },
            2: { value: 'oklch(0.40 0.09 255)' },
            3: { value: 'oklch(0.50 0.12 255)' },
            4: { value: 'oklch(0.70 0.12 250)' },
            5: { value: 'oklch(0.86 0.08 240)' },
          },
        },
        // BBS colours. Each one is AA (4.5:1) as text on bg.canvas, bg.surface and bg.elevated (preset.test.ts).
        bbs: {
          name: { value: 'oklch(0.780 0.150 150)' },
          trip: { value: 'oklch(0.820 0.130 85)' },
          quote: { value: 'oklch(0.800 0.140 140)' },
          anchor: { value: 'oklch(0.780 0.120 250)' },
          link: { value: 'oklch(0.800 0.110 230)' },
          linkVisited: { value: 'oklch(0.780 0.120 300)' },
          deleted: { value: 'oklch(0.700 0.010 265)' },
          // Background of the post an anchor points at; text.primary stays AA on it.
          targetBg: { value: 'oklch(0.300 0.050 250)' },
        },
      },
      shadows: {
        sm: {
          value: '0 1px 2px oklch(0 0 0 / 0.2)',
        },
        md: {
          value: '0 2px 8px oklch(0 0 0 / 0.25)',
        },
        lg: {
          value: '0 4px 16px oklch(0 0 0 / 0.3)',
        },
        overlayTop: {
          value: '0 -4px 12px oklch(0 0 0 / 0.35)',
        },
        glowAccent: {
          value: '0 0 16px oklch(0.700 0.235 260 / 0.25)',
        },
        glowAccentStrong: {
          value: '0 0 24px oklch(0.700 0.235 260 / 0.6)',
        },
        glowActive: {
          value: '0 0 10px oklch(0.75 0.15 155 / 0.3)',
        },
      },
    },
    extend: {
      keyframes: {
        marchingAnts: { to: { backgroundPosition: '8px 0, -8px 100%, 0 -8px, 100% 8px' } },
        borderBlink: {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.3' },
        },
        pulse: {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.4' },
        },
        // The splash layers slide from the back layer's spot into their own; both start hidden.
        splashMiddle: {
          '0%': { opacity: '0', transform: 'translate(calc(var(--splash-step) * -1), calc(var(--splash-step) * -1))' },
          '20%, 85%': { opacity: '1', transform: 'translate(0, 0)' },
          '100%': { opacity: '0', transform: 'translate(0, 0)' },
        },
        splashFront: {
          '0%, 15%': { opacity: '0', transform: 'translate(calc(var(--splash-step) * -1), calc(var(--splash-step) * -1))', boxShadow: 'none' },
          '35%': { opacity: '1', transform: 'translate(0, 0)', boxShadow: 'none' },
          '50%': { boxShadow: 'token(shadows.glowAccentStrong)' },
          '70%, 85%': { opacity: '1', transform: 'translate(0, 0)', boxShadow: 'token(shadows.glowAccent)' },
          '100%': { opacity: '0', transform: 'translate(0, 0)', boxShadow: 'none' },
        },
      },
    },
  },
});
