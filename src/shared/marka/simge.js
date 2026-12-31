// İnce çizgi simgeler ve logo. Her ekran aynı seti kullanır.
const P = {
  home: 'M4 11l8-7 8 7M6 9.5V20h12V9.5M10 20v-6h4v6', printer: 'M7 9V4h10v5M5 9h14v8h-3v3H8v-3H5zM8 14h8M16 12v.01', link: 'M9 8V4M15 8V4M7 8h10v4a5 5 0 0 1-10 0zM12 17v4', backup: 'M12 10c4.5 0 8-1.3 8-3s-3.5-3-8-3-8 1.3-8 3 3.5 3 8 3zM4 7v10c0 1.7 3.5 3 8 3s8-1.3 8-3V7M4 12c0 1.7 3.5 3 8 3s8-1.3 8-3',
  tables: 'M4 9h16M6 9v10M18 9v10M3 5h18v4H3z', delivery: 'M3 6h11v10H3zM14 10h4l3 3v3h-7zM7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', kitchen: 'M7 14h10v6H7zM7 14a4 4 0 1 1 1-7.8 4.5 4.5 0 0 1 8 0A4 4 0 1 1 17 14M7 17h10',
  cash: 'M3 6h18v12H3zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 9v.01M18 15v.01', customers: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 20c0-4 3-6 7-6s7 2 7 6M16 3.5a4 4 0 0 1 0 7M18 14c2.5.7 4 2.5 4 6', reservations: 'M4 5h16v16H4zM4 10h16M8 3v4M16 3v4M9 15l2 2 4-4',
  stock: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9', office: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6', staff: 'M3 6h18v13H3zM8.5 13a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM5.5 16.5c.5-2 5.5-2 6 0M15 10h3M15 14h3', menu: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11M9 8h6',
  report: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2', analysis: 'M4 20V10h4v10M10 20V4h4v16M16 20v-7h4v7M3 20h18', settings: 'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM19 12l2-1.5-2-3.5-2.4 1a7 7 0 0 0-2-1.2L14 4h-4l-.6 2.8a7 7 0 0 0-2 1.2L5 7l-2 3.5L5 12l-2 1.5L5 17l2.4-1a7 7 0 0 0 2 1.2L10 20h4l.6-2.8a7 7 0 0 0 2-1.2l2.4 1 2-3.5z',
  summary: 'M4 4h7v7H4zM13 4h7v4h-7zM13 11h7v9h-7zM4 14h7v6H4z', branches: 'M4 10v10h16V10M3 10l2-6h14l2 6a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0zM10 20v-5h4v5', platforms: 'M7 3h10v18H7zM11 18h2', owners: 'M4 8l4 4 4-7 4 7 4-4-2 11H6z', subscriptions: 'M3 6h18v12H3zM3 10h18M6 15h4', users: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4.5 3.5-7 8-7s8 2.5 8 7',
  send: 'M21 3L10 14M21 3l-7 18-4-7-7-4z', audits: 'M9 4h6v3H9zM9 5H5v16h14V5h-4M9 14l2 2 4-4', feedback: 'M4 4h16v12H9l-5 4zM8 9h8M8 12h5', royalty: 'M6 18L18 6M8 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM16 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', releases: 'M12 3v12M7 10l5 5 5-5M4 20h16',
  reports: 'M4 20h16M6 16v-5M11 16V6M16 16v-8',
  invoices: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  home: 'M4 12l8-8 8 8M6 10v10h12V10M10 20v-6h4v6', licenses: 'M14 10a4 4 0 1 0-3.5 4L13 16h2v2h2v2h3v-3l-6-6zM9.5 9.5h.01',
  setup: 'M3 5h18v11H3zM8 20h8M12 16v4M12 7.5v5M9.5 10.5L12 13l2.5-2.5',
  companies: 'M5 21V4h9v17M14 9h5v12M3 21h18M8 8h3M8 12h3M8 16h3',
  shop: 'M4 10v10h16V10M3 10l2-6h14l2 6a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0zM10 20v-5h4v5', shield: 'M12 3l8 3v6c0 5-3.5 7.5-8 9-4.5-1.5-8-4-8-9V6zM8.5 12l2.5 2.5 4.5-5', wifi: 'M3 9a14 14 0 0 1 18 0M6 13a9 9 0 0 1 12 0M9 16.5a4.5 4.5 0 0 1 6 0M12 20v.01', next: 'M9 5l7 7-7 7', done: 'M5 12l5 5 9-10',
};
export function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'simge'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', P[name] ?? P.summary); s.append(p); return s;
}
export function logo(sub = 'AUTOMATION') {
  const d = document.createElement('div'); d.className = 'logo'; d.innerHTML = '<img src="/marka/isaret-koyu.svg" alt=""><div><b>ÇEVİK<i>POS</i></b><small></small></div>'; d.querySelector('small').textContent = sub; return d;
}
