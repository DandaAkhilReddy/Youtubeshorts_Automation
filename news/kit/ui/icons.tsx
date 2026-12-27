/** Our own simple drawn icons. Nothing here copies a real product's mark. */
import type {CSSProperties, ReactNode} from 'react';
import {C} from './tokens';

type P = {size: number; color?: string; style?: CSSProperties};

const Line = ({size, color = 'currentColor', style, children, w = 2}: P & {children: ReactNode; w?: number}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke={color}
    strokeWidth={w}
    strokeLinecap="round"
    strokeLinejoin="round"
    style={{display: 'block', flex: 'none', ...style}}
  >
    {children}
  </svg>
);

/** The app's mark: a rounded square, violet to cyan, with a white speech bubble and tail. */
export const AppMark = ({size, id = 'mark'}: {size: number; id?: string}) => (
  <svg width={size} height={size} viewBox="0 0 64 64" style={{display: 'block', flex: 'none'}}>
    <defs>
      <linearGradient id={`${id}-g`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor={C.model} />
        <stop offset="1" stopColor={C.server} />
      </linearGradient>
    </defs>
    <rect width="64" height="64" rx="17" fill={`url(#${id}-g)`} />
    <path
      d="M20 17h24a7 7 0 0 1 7 7v12a7 7 0 0 1-7 7H31l-11 9 2.6-9.3A7 7 0 0 1 13 36V24a7 7 0 0 1 7-7z"
      fill={C.paper}
    />
  </svg>
);

export const ArrowUp = (p: P) => (
  <Line {...p} w={2.8}>
    <path d="M12 19V5M6 11l6-6 6 6" />
  </Line>
);
export const ParcelIcon = (p: P) => (
  <Line {...p}>
    <path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5zM3.5 7.5 12 12l8.5-4.5M12 12v9M7.8 5.2l8.5 4.6" />
  </Line>
);
export const CalendarIcon = (p: P) => (
  <Line {...p}>
    <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
    <path d="M3.5 10h17M8 3v4M16 3v4" />
  </Line>
);
export const StockIcon = (p: P) => (
  <Line {...p}>
    <rect x="3.5" y="12.5" width="8" height="8" rx="1" />
    <rect x="12.5" y="12.5" width="8" height="8" rx="1" />
    <rect x="8" y="4" width="8" height="8" rx="1" />
  </Line>
);
export const BankIcon = (p: P) => (
  <Line {...p}>
    <path d="M3 9.5 12 4l9 5.5zM5 10.5v7M9.5 10.5v7M14.5 10.5v7M19 10.5v7M3 20h18" />
  </Line>
);
export const SearchIcon = (p: P) => (
  <Line {...p} w={2.4}>
    <circle cx="10.5" cy="10.5" r="6.5" />
    <path d="m15.5 15.5 5 5" />
  </Line>
);
export const CancelIcon = (p: P) => (
  <Line {...p} w={2.4}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="m8.8 8.8 6.4 6.4M15.2 8.8l-6.4 6.4" />
  </Line>
);
export const DatabaseIcon = (p: P) => (
  <Line {...p}>
    <ellipse cx="12" cy="5.5" rx="7.5" ry="2.8" />
    <path d="M4.5 5.5v13c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8v-13M4.5 12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8" />
  </Line>
);
export const ServerIcon = (p: P) => (
  <Line {...p}>
    <rect x="3.5" y="4" width="17" height="7" rx="1.8" />
    <rect x="3.5" y="13" width="17" height="7" rx="1.8" />
    <path d="M7 7.5h.01M7 16.5h.01M11 7.5h6M11 16.5h6" />
  </Line>
);
export const BackChevron = (p: P) => (
  <Line {...p} w={2.6}>
    <path d="M15 5l-7 7 7 7" />
  </Line>
);

/** Phone status bar glyphs: signal, wifi, battery. */
export const StatusGlyphs = ({color, scale = 1}: {color: string; scale?: number}) => (
  <svg width={104 * scale} height={28 * scale} viewBox="0 0 104 28" style={{display: 'block'}}>
    {[0, 1, 2, 3].map((i) => (
      <rect key={i} x={i * 8} y={20 - i * 5} width="5.5" height={6 + i * 5} rx="1.5" fill={color} />
    ))}
    <path d="M38 11.5a17 17 0 0 1 24 0l-12 13z" fill={color} />
    <rect x="68" y="6" width="30" height="16" rx="4.5" fill="none" stroke={color} strokeWidth="2.2" />
    <rect x="71" y="9" width="19" height="10" rx="2" fill={color} />
    <rect x="99.5" y="11" width="3" height="6" rx="1.5" fill={color} />
  </svg>
);

// ---------------------------------------------------------------- added for the full film
export const CheckIcon = (p: P) => (
  <Line {...p} w={3}>
    <path d="M5 12.5l4.6 4.6L19 7.5" />
  </Line>
);
export const CrossIcon = (p: P) => (
  <Line {...p} w={3}>
    <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
  </Line>
);
export const FileIcon = (p: P) => (
  <Line {...p}>
    <path d="M6 3.5h8l4.5 4.5v12.5H6zM14 3.5V8h4.5" />
  </Line>
);
/** Our app that helps with code: a dark rounded square with a pair of brackets. */
export const CodeMark = ({size}: {size: number}) => (
  <svg width={size} height={size} viewBox="0 0 64 64" style={{display: 'block', flex: 'none'}}>
    <rect width="64" height="64" rx="17" fill="#2F9C8C" />
    <path
      d="M25 20L13 32l12 12M39 20l12 12-12 12"
      fill="none"
      stroke="#F2FBF9"
      strokeWidth="6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
/** The mark of the new AI app on the phone: a plain disc with a small spark. */
export const NewMark = ({size}: {size: number}) => (
  <svg width={size} height={size} viewBox="0 0 64 64" style={{display: 'block', flex: 'none'}}>
    <circle cx="32" cy="32" r="32" fill="#D9577E" />
    <path
      d="M32 13c2.6 11 7.400 16.400 19 19-11.600 2.600-16.400 8-19 19-2.600-11-7.400-16.400-19-19 11.600-2.600 16.400-8 19-19z"
      fill="#FFF3F6"
    />
  </svg>
);
export const BatteryIcon = ({size, level, color, line}: {size: number; level: number; color: string; line: string}) => (
  <svg width={size} height={size / 2} viewBox="0 0 120 60" style={{display: 'block'}}>
    <rect x="3" y="3" width="104" height="54" rx="14" fill="none" stroke={line} strokeWidth="6" />
    <rect x="111" y="20" width="7" height="20" rx="3.500" fill={line} />
    <rect x="12" y="12" width={86 * level} height="36" rx="6" fill={color} />
  </svg>
);
