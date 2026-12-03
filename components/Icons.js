export function Icon({ name, size = 20, ...props }) {
  const paths = {
    gift: <><rect x="3" y="8" width="18" height="4" rx="1" /><path d="M5 12v9h14v-9M12 8v13M12 8H8.5A3 3 0 1 1 12 5.5V8Zm0 0h3.5A3 3 0 1 0 12 5.5V8Z" /></>,
    star: <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9L12 3Z" />,
    people: <><circle cx="9" cy="8" r="3" /><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6M18 15a5 5 0 0 1 3 4v2" /></>,
    trophy: <><path d="M8 3h8v7a4 4 0 0 1-8 0V3ZM8 5H4v3a4 4 0 0 0 4 4m8-7h4v3a4 4 0 0 1-4 4M12 14v6m-4 1h8" /></>,
    download: <><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5" /></>,
    arrow: <path d="M4 12h16m-6-6 6 6-6 6" />,
    check: <path d="m5 12 4 4L19 6" />,
    refresh: <><path d="M20 8A8 8 0 1 0 20 16M20 3v5h-5" /></>,
    search: <><circle cx="10" cy="10" r="6" /><path d="m15 15 6 6" /></>,
    sparkle: <><path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3Z" /><path d="m20 2 .5 1.5L22 4l-1.5.5L20 6l-.5-1.5L18 4l1.5-.5L20 2Z" /></>,
    coffee: <><path d="M4 8h13v7a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V8Zm13 1h2a3 3 0 0 1 0 6h-2M7 3v2m4-2v2m4-2v2" /></>,
    lock: <><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V6a4 4 0 0 1 8 0v4m-4 5v2" /></>,
    screen: <><rect x="2" y="3" width="20" height="14" rx="2" /><path d="M8 21h8m-4-4v4M5 6h3M5 6v3m14 5h-3m3 0v-3" /></>,
    play: <path d="m8 4 12 8-12 8V4Z" />,
    pause: <><path d="M8 4v16M16 4v16" /></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>{paths[name] || paths.gift}</svg>;
}

export function GiftArt({ small = false }) {
  return (
    <svg className={small ? 'gift-art small' : 'gift-art'} viewBox="0 0 280 245" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={small ? 'box-small' : 'box'} x1="60" y1="130" x2="211" y2="205" gradientUnits="userSpaceOnUse"><stop stopColor="#f5d992" /><stop offset=".5" stopColor="#d7a54e" /><stop offset="1" stopColor="#9b6928" /></linearGradient>
        <linearGradient id={small ? 'lid-small' : 'lid'} x1="50" y1="100" x2="230" y2="150" gradientUnits="userSpaceOnUse"><stop stopColor="#ffe9b2" /><stop offset="1" stopColor="#c4974b" /></linearGradient>
      </defs>
      <ellipse cx="141" cy="220" rx="89" ry="12" fill="#000" opacity=".18" />
      <path d="m65 123 82 24 71-27v75l-71 30-82-28v-74Z" fill={`url(#${small ? 'box-small' : 'box'})`} />
      <path d="m147 148 71-28v75l-71 30v-77Z" fill="#b98435" opacity=".65" />
      <path d="m53 104 79-26 99 30-84 33-94-26v-11Z" fill={`url(#${small ? 'lid-small' : 'lid'})`} />
      <path d="m53 115 94 27v18l-94-29v-16Z" fill="#e1ba6d" />
      <path d="m147 142 84-34v19l-84 33v-18Z" fill="#b07c32" />
      <path d="m99 89 21-7 99 31-20 8-100-32Z" fill="#a32334" />
      <path d="m89 116 22 6v91l-22-8v-89Z" fill="#b5263e" />
      <path d="m188 127 17-7v81l-17 7v-81Z" fill="#872235" />
      <path d="m87 93 23 7 82-29-24-6-81 28Z" fill="#ca3b49" transform="translate(0 21)" />
      <path d="M139 93c-24-52-68-42-57-17 8 17 35 17 57 17Z" stroke="#cf4553" strokeWidth="14" />
      <path d="M140 93c4-56 49-64 49-35 0 21-26 30-49 35Z" stroke="#af263d" strokeWidth="14" />
      <ellipse cx="140" cy="93" rx="14" ry="11" fill="#d64b57" transform="rotate(-12 140 93)" />
      <path d="m49 56 3 9 9 3-9 3-3 9-3-9-9-3 9-3 3-9Zm174 5 3 8 8 3-8 3-3 8-3-8-8-3 8-3 3-8ZM34 147l2 6 6 2-6 2-2 6-2-6-6-2 6-2 2-6Z" fill="#efd393" />
      <circle cx="215" cy="165" r="3" fill="#efd393" /><circle cx="72" cy="35" r="2" fill="#efd393" /><circle cx="245" cy="122" r="2" fill="#efd393" />
    </svg>
  );
}
