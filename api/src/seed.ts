// First-run content. Everything here is editable later in /admin, so the seed only has to be a
// sensible starting point. Copy is deliberately short: no filler words.

export const seedSettings: Record<string, string> = {
  name: 'Max',
  short_name: 'Max',
  role: 'Software engineer',
  role_de: 'Softwareentwickler',
  tagline: 'I build web platforms end to end: Java backends, Angular frontends, shipped with Docker and the cloud.',
  tagline_de: 'Ich baue Webplattformen von Anfang bis Ende: Java-Backends, Angular-Frontends, ausgeliefert mit Docker und der Cloud.',
  about:
    'Two years at **Capgemini** on a Deutsche Telekom customer platform used by thousands of people. I worked across the stack: Angular screens, Java services, REST APIs, SQL and production incidents.\n\n' +
    'Now I study for a **Master’s in Computer Science at the University of Zürich**, with a minor in business. I like systems that stay simple, fast and boring to operate.\n\n' +
    'Off the keyboard: gym, productivity systems, and too many languages.',
  about_de:
    'Zwei Jahre bei **Capgemini** an einer Kundenplattform der Deutschen Telekom, die Tausende Menschen nutzen. Ich habe im ganzen Stack gearbeitet: Angular-Oberflächen, Java-Services, REST-APIs, SQL und Produktionsvorfälle.\n\n' +
    'Jetzt studiere ich **Informatik (Master) an der Universität Zürich**, mit Nebenfach Betriebswirtschaft. Ich mag Systeme, die einfach, schnell und langweilig im Betrieb bleiben.\n\n' +
    'Abseits der Tastatur: Gym, Produktivitätssysteme und zu viele Sprachen.',
  location: 'Zürich, Switzerland',
  location_de: 'Zürich, Schweiz',
  github_user: 'tehcmanmax',
  linkedin_url: 'https://www.linkedin.com/in/tehcmanmax',
  donate_url: '',
  open_to_work: '1',
};

type Item = { kind: string; data: Record<string, unknown> };

export const seedItems: Item[] = [
  // ---- experience ----
  {
    kind: 'experience',
    data: {
      period: '2024 — 2025',
      role: 'Software Engineer',
      role_de: 'Softwareentwickler',
      org: 'Capgemini',
      url: 'https://www.capgemini.com',
      text: 'Customer-management platform for Deutsche Telekom, used by thousands of internal users. Frontend and backend architecture, production fixes, code reviews, onboarding new developers.',
      text_de: 'Kundenmanagement-Plattform für die Deutsche Telekom mit Tausenden internen Nutzern. Frontend- und Backend-Architektur, Fehlerbehebung in Produktion, Code-Reviews, Einarbeitung neuer Entwickler.',
      tags: ['Java', 'Spring Boot', 'Angular', 'NgRx', 'SQL', 'Scrum'],
    },
  },
  {
    kind: 'experience',
    data: {
      period: '2023 — 2024',
      role: 'Junior Software Engineer (Full-Stack)',
      role_de: 'Junior-Softwareentwickler (Full-Stack)',
      org: 'Capgemini',
      url: 'https://www.capgemini.com',
      text: 'Built REST APIs and full-stack features under strict latency, volume and security requirements. Refactored legacy code and resolved complex bugs.',
      text_de: 'REST-APIs und Full-Stack-Features unter strengen Anforderungen an Latenz, Volumen und Sicherheit. Legacy-Code refaktoriert und komplexe Bugs gelöst.',
      tags: ['Java', 'REST', 'TypeScript', 'RxJS'],
    },
  },
  // ---- education ----
  {
    kind: 'education',
    data: {
      period: 'until 2027',
      period_de: 'bis 2027',
      title: 'MSc Computer Science, minor Business',
      title_de: 'MSc Informatik, Nebenfach BWL',
      org: 'University of Zürich',
      url: 'https://www.uzh.ch',
      text: 'Software engineering, testing, distributed systems.',
      text_de: 'Software Engineering, Testen, verteilte Systeme.',
    },
  },
  {
    kind: 'education',
    data: {
      period: '2019 — 2023',
      title: 'BSc Computer Science (Engineer)',
      title_de: 'BSc Informatik (Ingenieur)',
      org: 'Adam Mickiewicz University, Poznań',
      url: 'https://amu.edu.pl/en',
      text: 'GPA 4.26 / 5. Thesis: software design patterns in engineering projects.',
      text_de: 'Notenschnitt 4,26 / 5. Abschlussarbeit: Entwurfsmuster in Engineering-Projekten.',
    },
  },
  {
    kind: 'education',
    data: {
      period: '2018',
      title: 'Exchange year',
      title_de: 'Austauschjahr',
      org: 'Redwood High School, Visalia, California',
      text: 'US history, video contests, American football, 100+ volunteer hours.',
      text_de: 'US-Geschichte, Videowettbewerbe, American Football, über 100 Stunden Freiwilligenarbeit.',
    },
  },
  // ---- projects ----
  {
    kind: 'project',
    data: {
      name: 'Saynudge',
      url: 'https://tehcmanmax.github.io/saynudge/',
      repo: 'https://github.com/tehcmanmax/saynudge',
      text: 'Open-source, privacy-focused Android lock-screen voice reminder app. Transcribes via Groq Whisper free tier or a zero-network offline mode, resets expired notes to a 30-day Bin at 4:00 AM, and syncs optionally with DAVx5.',
      text_de: 'Open-Source-Android-App für private Sprach-Erinnerungen direkt vom Sperrbildschirm. Transkribiert kostenlos über Groq Whisper oder lokal im Offline-Modus, verschiebt abgelaufene Notizen um 4:00 Uhr in einen 30-Tage-Papierkorb und synchronisiert optional per DAVx5.',
      tags: ['Kotlin', 'Jetpack Compose', 'Android', 'Whisper', 'DAVx5'],
      featured: true,
    },
  },
  {
    kind: 'project',
    data: {
      name: 'Stateris',
      url: 'https://tehcmanmax.github.io/stateris/',
      repo: 'https://github.com/tehcmanmax/stateris',
      text: 'Open-source Android crypto & multi-asset portfolio tracker. Picks up on-chain wallet inflows across 14 blockchains, imports/exports CSV files, computes WAC/FIFO/LIFO cost basis in BigDecimal, and updates via Obtainium.',
      text_de: 'Open-Source-Android-App zum Tracken von Krypto- und Multi-Asset-Portfolios. Erkennt On-Chain-Wallet-Eingänge auf 14 Blockchains, importiert/exportiert CSV-Dateien, rechnet WAC/FIFO/LIFO in BigDecimal und aktualisiert über Obtainium.',
      tags: ['Kotlin', 'Jetpack Compose', 'Android', 'Room', 'Crypto'],
      featured: true,
    },
  },
  {
    kind: 'project',
    data: {
      name: 'MatchRent',
      url: 'https://matchrent.matchrent.workers.dev',
      text: 'AI agents for tenants and landlords in Zürich. Accounts, matching, viewings and screening on a free Cloudflare stack.',
      text_de: 'KI-Agenten für Mieter und Vermieter in Zürich. Konten, Matching, Besichtigungen und Screening auf einem kostenlosen Cloudflare-Stack.',
      tags: ['Workers', 'D1', 'Workers AI'],
      featured: true,
    },
  },
  {
    kind: 'project',
    data: {
      name: 'tehcman.pages.dev',
      url: 'https://tehcman.pages.dev',
      repo: 'https://github.com/tehcmanmax/tehcman',
      text: 'This site. A small CMS with comments, direct messages, live cursors and chat. Angular, Tailwind, Cloudflare; a Quarkus + Postgres twin runs in Docker.',
      text_de: 'Diese Seite. Ein kleines CMS mit Kommentaren, Direktnachrichten, Live-Cursorn und Chat. Angular, Tailwind, Cloudflare; ein Quarkus-+-Postgres-Zwilling läuft in Docker.',
      tags: ['Angular', 'Tailwind', 'Quarkus', 'Docker'],
      featured: true,
    },
  },
  {
    kind: 'project',
    data: {
      name: 'todo-today',
      repo: 'https://github.com/tehcmanmax/todo-today',
      text: 'Yet another to-do app, for the terminal. Installs with Homebrew.',
      text_de: 'Noch eine To-do-App, fürs Terminal. Installation per Homebrew.',
      tags: ['Shell', 'Homebrew'],
    },
  },
  {
    kind: 'project',
    data: {
      name: 'Uhelp',
      repo: 'https://github.com/tehcmanmax/Uhelp',
      text: 'Telegram bot that points people to verified ways of helping Ukraine.',
      text_de: 'Telegram-Bot, der Menschen zu geprüften Wegen führt, der Ukraine zu helfen.',
      tags: ['Java', 'Telegram API'],
    },
  },
  {
    kind: 'project',
    data: {
      name: 'HTML/CSS to Angular 17',
      url: 'https://joncarter.netlify.app',
      repo: 'https://github.com/tehcmanmax/html-css-to-angular17',
      text: 'A static portfolio template refactored into Angular components.',
      text_de: 'Eine statische Portfolio-Vorlage, umgebaut in Angular-Komponenten.',
      tags: ['Angular'],
    },
  },
  {
    kind: 'project',
    data: {
      name: 'sorting-benchmark',
      repo: 'https://github.com/tehcmanmax/sorting-benchmark',
      text: 'Sorting algorithms, benchmarked in C++.',
      text_de: 'Sortieralgorithmen, gemessen in C++.',
      tags: ['C++'],
    },
  },
  // ---- skills ----
  { kind: 'skill', data: { group: 'Backend', group_de: 'Backend', items: ['Java', 'Spring Boot', 'Quarkus', 'REST', 'JPA', 'Python'] } },
  { kind: 'skill', data: { group: 'Frontend', group_de: 'Frontend', items: ['Angular', 'TypeScript', 'RxJS', 'NgRx', 'Tailwind', 'React'] } },
  { kind: 'skill', data: { group: 'Data & cloud', group_de: 'Daten & Cloud', items: ['SQL', 'PostgreSQL', 'Docker', 'AWS', 'Cloudflare', 'CI/CD'] } },
  // ---- languages ----
  { kind: 'language', data: { name: 'Ukrainian', name_de: 'Ukrainisch', level: 5, note: 'native', note_de: 'Muttersprache' } },
  { kind: 'language', data: { name: 'Russian', name_de: 'Russisch', level: 5, note: 'native', note_de: 'Muttersprache' } },
  { kind: 'language', data: { name: 'English', name_de: 'Englisch', level: 5, note: 'fluent', note_de: 'fließend' } },
  { kind: 'language', data: { name: 'Polish', name_de: 'Polnisch', level: 5, note: 'native', note_de: 'Muttersprache' } },
  { kind: 'language', data: { name: 'German', name_de: 'Deutsch', level: 4, note: 'good', note_de: 'gute Kenntnisse' } },
  { kind: 'language', data: { name: 'Italian', name_de: 'Italienisch', level: 3, note: 'conversational', note_de: 'gesprächssicher' } },
  { kind: 'language', data: { name: 'French', name_de: 'Französisch', level: 1, note: 'beginner', note_de: 'Anfänger' } },
  // ---- certificates ----
  { kind: 'cert', data: { name: 'AWS Certified Cloud Practitioner', year: '2024' } },
  { kind: 'cert', data: { name: 'Angular NgRx', year: '2023' } },
  { kind: 'cert', data: { name: 'RxJS in Angular: Reactive Development', year: '2023' } },
  { kind: 'cert', data: { name: 'Clean Code: Writing Code for Humans', year: '2023' } },
  { kind: 'cert', data: { name: 'Building and Orchestrating Containers with Docker Compose', year: '2022' } },
  { kind: 'cert', data: { name: 'Java Programming Masterclass (Udemy)', year: '2021' } },
  // ---- beyond code ----
  { kind: 'beyond', data: { icon: '🏋️', text: 'Gym regular', text_de: 'Stammgast im Gym' } },
  { kind: 'beyond', data: { icon: '⏳', text: 'Productivity nerd', text_de: 'Produktivitäts-Nerd' } },
  { kind: 'beyond', data: { icon: '🗣️', text: 'Seven languages, some better than others', text_de: 'Sieben Sprachen, manche besser als andere' } },
  { kind: 'beyond', data: { icon: '🚚', text: 'Owned a delivery company (sp. z o.o.)', text_de: 'Inhaber einer Lieferfirma (sp. z o.o.)' } },
  { kind: 'beyond', data: { icon: '₿', text: 'Crypto investor', text_de: 'Krypto-Investor' } },
];

export const seedPosts = [
  {
    slug: 'rebuilding-tehcman',
    title: 'Rebuilding tehcman.com for zero francs a month',
    title_de: 'tehcman.com für null Franken im Monat neu gebaut',
    summary: 'WordPress in 2022, an unfinished Angular + Quarkus rewrite in 2024, and this version. What changed and what it costs.',
    summary_de: 'WordPress 2022, ein unfertiger Angular-+-Quarkus-Neubau 2024 und diese Version. Was sich geändert hat und was es kostet.',
    tags: 'meta,angular,cloudflare',
    body: `The first tehcman.com ran on WordPress and Elementor, on shared hosting I paid for every year. It looked fine and did nothing.

In 2024 I started a rewrite in Angular and Quarkus. It stopped at a login form.

This version shipped. The stack:

- **Angular + Tailwind** for the frontend, with Aura-style toast notifications.
- **Cloudflare Pages** serves the app; a **Worker** answers \`/api\`.
- **D1** (SQLite) stores posts, comments, messages and accounts.
- A **Durable Object** keeps everyone who is on the site in one room, so you can see other cursors and chat.
- A **Quarkus + Postgres** twin of the API runs with \`docker compose up\`, ready for AWS.

Cost: CHF 0. The free tiers cover a personal site many times over.

Want the old one? Take the [time machine](/time-machine).`,
    body_de: `Das erste tehcman.com lief auf WordPress und Elementor, auf Shared Hosting, das ich jedes Jahr bezahlt habe. Es sah gut aus und tat nichts.

2024 habe ich einen Neubau mit Angular und Quarkus begonnen. Er endete bei einem Login-Formular.

Diese Version ist live. Der Stack:

- **Angular + Tailwind** fürs Frontend, mit Toast-Benachrichtigungen im Aura-Stil.
- **Cloudflare Pages** liefert die App aus; ein **Worker** beantwortet \`/api\`.
- **D1** (SQLite) speichert Beiträge, Kommentare, Nachrichten und Konten.
- Ein **Durable Object** hält alle Besucher in einem Raum, damit man andere Cursor sieht und chatten kann.
- Ein **Quarkus-+-Postgres**-Zwilling der API läuft mit \`docker compose up\`, bereit für AWS.

Kosten: CHF 0. Die Gratis-Kontingente reichen für eine persönliche Seite um ein Vielfaches.

Lust auf die alte Version? Nimm die [Zeitmaschine](/time-machine).`,
  },
];
