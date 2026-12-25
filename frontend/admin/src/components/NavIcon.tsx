import type { ReactNode } from 'react';
import type { AdminRoute } from '../router';

const ICON_PATHS: Record<AdminRoute, ReactNode> = {
  '/login': null,
  '/overview': (
    <>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.6" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.6" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.6" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.6" />
    </>
  ),
  '/users': (
    <>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3.5 20c.4-3 2.6-4.8 5.5-4.8s5.1 1.8 5.5 4.8" />
      <path d="M16 5.2a3 3 0 0 1 0 5.6" />
      <path d="M17.4 15.5c1.7.4 2.8 1.9 3.1 4.5" />
    </>
  ),
  '/verifications': (
    <>
      <path d="M12 3.2 19 6v5.4c0 4.2-2.8 7.2-7 9.4-4.2-2.2-7-5.2-7-9.4V6l7-2.8Z" />
      <path d="m9 11.8 2.1 2.1 4-4.2" />
    </>
  ),
  '/invite-codes': (
    <>
      <path d="M3.5 8.5a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v1.2a1.8 1.8 0 0 0 0 3.6v1.2a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-1.2a1.8 1.8 0 0 0 0-3.6V8.5Z" />
      <path d="M14 7v2M14 11v2M14 15v2" />
    </>
  ),
  '/enforcement': (
    <>
      <path d="M12 3.2 18.5 5.8v4.9c0 3.8-2.5 6.6-6.5 8.6-4-2-6.5-4.8-6.5-8.6V5.8L12 3.2Z" />
      <path d="M9.2 9.2v2.4M14.8 9.2v2.4" />
      <path d="M9.4 15.2c1.6 1 3.6 1 5.2 0" />
    </>
  ),
  '/listings': (
    <>
      <path d="M4 5.5c2.7-.9 5.4-.7 8 1 2.6-1.7 5.3-1.9 8-1v12.4c-2.7-.9-5.4-.7-8 1-2.6-1.7-5.3-1.9-8-1V5.5Z" />
      <path d="M12 6.5v12.4" />
    </>
  ),
  '/reservations': (
    <>
      <rect x="3.8" y="5" width="16.4" height="15" rx="2.2" />
      <path d="M3.8 9.6h16.4M8 3.2v3.4M16 3.2v3.4" />
      <path d="m8.8 14.4 2.2 2.2 4.2-4.4" />
    </>
  ),
  '/locations': (
    <>
      <path d="M12 21c4-4.2 6.3-7.2 6.3-10.3A6.3 6.3 0 0 0 5.7 10.7C5.7 13.8 8 16.8 12 21Z" />
      <circle cx="12" cy="10.5" r="2.3" />
    </>
  ),
  '/booking': (
    <>
      <path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="12" r="2" />
      <circle cx="17" cy="17" r="2" />
    </>
  ),
  '/reports': (
    <>
      <path d="M6 21V4" />
      <path d="M6 5c3.4-1.6 6.6 1.4 10 0v8c-3.4 1.4-6.6-1.6-10 0V5Z" />
    </>
  ),
  '/appeals': (
    <>
      <path d="M12 4v16M7 20h10" />
      <path d="M5 7h14" />
      <path d="M5 7 3 13h4L5 7ZM19 7l-2 6h4l-2-6Z" />
    </>
  ),
  '/audit': (
    <>
      <path d="M6 3.5h8l4 4V20a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 5 20V5A1.5 1.5 0 0 1 6.5 3.5Z" />
      <path d="M14 3.5V8h4M8.5 12.5h7M8.5 16h5" />
    </>
  ),
};

export function NavIcon({ route }: { route: AdminRoute }) {
  const path = ICON_PATHS[route];
  if (!path) {
    return null;
  }
  return (
    <svg
      className="nav-icon"
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {path}
    </svg>
  );
}
