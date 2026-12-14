/** Drawn for this app: simple lines that take the colour of their text. */
const P: Record<string, string> = {
  Home: 'M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z', 'My Companion': 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 20c0-4 3-6 7-6s7 2 7 6', Reminders: 'M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 21h4',
  Calendar: 'M5 6h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zM4 10h16M8 3v4M16 3v4', Email: 'M4 6h16v12H4zM4 7l8 6 8-6', Wardrobe: 'M12 8a2 2 0 1 0-2-2M12 8v2L3 17c-1 .8-.5 2 .6 2h16.800c1.100 0 1.600-1.200.6-2l-9-7', Settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4',
};
export function Icon({ name }: { name: string }) { return <svg className="icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={P[name] ?? ''} /></svg>; }
