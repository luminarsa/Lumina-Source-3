// we all need a shoulder to cry on

export const SOURCES = [

    {
        key: '02movie',
        label: '02Movie',
        sourceFile: '02movie',
        proxyParam: '02m',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
    },

    {
        key: '3eyedraven',
        label: '3eyedraven',
        sourceFile: '3eyedraven',
        proxyParam: '3er',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: false,
        cdnHeaders: [{
            pattern: /3eyedraven\.watch/i,
            headers: {
                Referer: 'https://3eyedraven.watch/',
                Origin: 'https://3eyedraven.watch',
            },
        }],
    },

    {
        key: '4khdhub',
        label: '4KHDHub',
        sourceFile: '4khdhub',
        proxyParam: '4kh',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
    },

    {
        key: '4movies',
        label: '4Movies',
        sourceFile: '4movies',
        proxyParam: '4m',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        cdnHeaders: [{
            pattern: /4movie\.in|aapanel\.devcorp\.me/i,
            headers: {
                Referer: 'https://4movie.in/',
                Origin: 'https://4movie.in',
            },
        }],
    },

    {
        key: '123anime',
        label: '123Anime',
        sourceFile: '123anime',
        proxyParam: 'a1',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: false,
        dedicated: true,
        cdnHeaders: [{
            pattern: /hlsx\d+cdn\.|burntburst\d+\.store|echovideo\.ru/i,
            headers: {
                Referer: 'https://play2.echovideo.ru/',
                Origin: 'https://play2.echovideo.ru',
            },
        }],
    },

    {
        key: '111477',
        label: '111477',
        sourceFile: '111477',
        proxyParam: 'a11',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        dedicated: true,
        cdnHeaders: [{
            pattern: /111477\.xyz/i,
            headers: {
                Referer: 'https://st.111477.xyz/',
                Origin: 'https://st.111477.xyz',
            },
        }],
    },

    {
        key: 'aether',
        label: 'Aether',
        sourceFile: 'aether',
        proxyParam: 'aet',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        cdnHeaders: [{
            pattern: /raccoonunbutteredbagel\.zip|1x2\.space|kaxate\.fun|mechanicalserenity\.xyz|reelvault\.click|visionaryfounderslab\.site|goldenkite\.top|aether\.ist/i,
            headers: {
                Referer: 'https://aether.st/',
                Origin: 'https://aether.st',
            },
        }],
    },

    {
        key: 'anikoto',
        label: 'Anikoto',
        sourceFile: 'anikoto',
        proxyParam: 'ako',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        dedicated: true,
        cdnHeaders: [{
            pattern: /megaplay\.buzz|shiora\.top|nexabloom\.top/i,
            headers: {
                Referer: 'https://megaplay.buzz/',
                Origin: 'https://megaplay.buzz',
            },
        }],
    },

    {
        key: 'animeparadise',
        label: 'AnimeParadise',
        sourceFile: 'animeparadise',
        proxyParam: 'ap',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: false,
        dedicated: true,
        cdnHeaders: [{
            pattern: /animeparadise\.moe/i,
            headers: {
                Referer: 'https://animeparadise.moe/',
                Origin: 'https://animeparadise.moe',
            },
        }],
    },

    {
        key: 'anizone',
        label: 'AniZone',
        sourceFile: 'anizone',
        proxyParam: 'anz',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        dedicated: true,
        cdnHeaders: [{
            pattern: /anizone\.to/i,
            headers: {
                Referer: 'https://anizone.to/',
                Origin: 'https://anizone.to',
            },
        }],
    },

    {
        key: 'anthra',
        label: 'Anthra',
        sourceFile: 'anthra',
        proxyParam: 'ant',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        cdnHeaders: [{
            pattern: /anthra\.to|shegu\.net|streamflix\.one/i,
            headers: {
                Referer: 'https://player.anthra.to/',
                Origin: 'https://player.anthra.to',
            },
        }],
    },

    {
        key: 'anilight',
        label: 'AniLight',
        sourceFile: 'anilight',
        proxyParam: 'anl',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        dedicated: true,
        cdnHeaders: [{
            pattern: /anilight\.live/i,
            headers: {
                Referer: 'https://anilight.live/',
                Origin: 'https://anilight.live',
            },
        }],
    },

    {
        key: 'anv',
        label: 'ANV',
        sourceFile: 'anv',
        proxyParam: 'anv',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        dedicated: true,
        cdnHeaders: [{
            pattern: /anv\.to/i,
            headers: {
                Referer: 'https://anv.to/',
                Origin: 'https://anv.to',
            },
        }],
    },

    {
        key: 'bikiniflix',
        label: 'BikiniFlix',
        sourceFile: 'bikiniflix',
        proxyParam: 'bkf',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: false,
        dedicated: true,
        cdnHeaders: [{
            pattern: /bikiniflix\.xyz/i,
            headers: {
                Referer: 'https://bikiniflix.xyz/',
                Origin: 'https://bikiniflix.xyz',
            },
        }],
    },

    {
        key: 'braflix',
        label: 'Braflix',
        sourceFile: 'braflix',
        proxyParam: 'bf',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        dedicated: true,
        cdnHeaders: [{
            pattern: /braflix\.dev/i,
            headers: {
                Referer: 'https://braflix.dev/',
                Origin: 'https://braflix.dev',
            },
        }],
    },

    {
        key: 'castle',
        label: 'Castle',
        sourceFile: 'castle',
        proxyParam: 'cst',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        dedicated: true,
    },

    {
        key: 'chillflix',
        label: 'ChillFlix',
        sourceFile: 'chillflix',
        proxyParam: 'cf',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        cdnHeaders: [{
            pattern: /chillflix\.pw|chillflix\.lol|nextgencloudfabric\.com/i,
            headers: {
                Referer: 'https://www.chillflix.pw/',
                Origin: 'https://www.chillflix.pw',
            },
        }],
    },

    {
        key: 'cinejoy',
        label: 'Cinejoy',
        sourceFile: 'cinejoy',
        proxyParam: 'cj',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        cdnHeaders: [{
            pattern: /cinejoy\.pk|wing\.st/i,
            headers: {
                Referer: 'https://cinejoy.pk/',
                Origin: 'https://cinejoy.pk',
            },
        }],
    },

    {
        key: 'cinemaos',
        label: 'CinemaOS',
        sourceFile: 'cinemaos',
        proxyParam: 'cos',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        cdnHeaders: [{
            pattern: /cinemaos\.live/i,
            headers: {
                Referer: 'https://cinemaos.live/',
                Origin: 'https://cinemaos.live',
            },
        }],
    },

    {
        key: 'cinezo',
        label: 'Cinezo',
        sourceFile: 'cinezo',
        proxyParam: 'cz',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        cdnHeaders: [{
            pattern: /flikhub\.net|punkflix\.net|cinezo\.live/i,
            headers: {
                Referer: 'https://player.cinezo.live/',
                Origin: 'https://player.cinezo.live',
            },
        }],
    },

    {
        key: 'cno',
        label: 'Cno',
        sourceFile: 'cno',
        proxyParam: 'cno',
        timeout: 25000,
        jitter: 300,
        retries: 1,
        multiUrl: true,
        dedicated: true,
        cdnHeaders: [{
            pattern: /beta\.cno\.to/i,
            headers: {
                Referer: 'https://beta.cno.to/',
                Origin: 'https://beta.cno.to',
            },
        }, {
            pattern: /cno\.to/i,
            headers: {
                Referer: 'https://cno.to/',
                Origin: 'https://cno.to',
            },
        }, {
            pattern: /dexter\.pw/i,
            headers: {
                Referer: 'https://dexter.pw/',
                Origin: 'https://dexter.pw',
            },
        }],
    },

    {
        key: 'cyneva',
        label: 'Cyneva',
        sourceFile: 'cyneva',
        proxyParam: 'cyn',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        cdnHeaders: [{
            pattern: /cyneva\.space|cursed\.st|daoban\.lol|bright67\.online|lightspeed\.st|planetaryodyssey\.xyz|phim1280\.tv|hakunaymatata\.com/i,
            headers: {
                Referer: 'https://cyneva.space/',
                Origin: 'https://cyneva.space',
            },
        }],
    },

    {
        key: 'driftly',
        label: 'Driftly',
        sourceFile: 'driftly',
        proxyParam: 'df',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        cdnHeaders: [{
            pattern: /shegu\.net|ultravioletnomad\.lol|hscow\.com|driftly\.live/i,
            headers: {
                Referer: 'https://driftly.live/',
                Origin: 'https://driftly.live',
            },
        }],
    },

    {
        key: 'flaxmovies',
        label: 'FlaxMovies',
        sourceFile: 'flaxmovies',
        proxyParam: 'fx',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        cdnHeaders: [{
            pattern: /themoviebox\.uk|vidrock\.|orbitingdreams\.xyz|fastcloud\.live|deton444eik\.com/i,
            headers: {
                Referer: 'https://themoviebox.uk/',
                Origin: 'https://themoviebox.uk',
            },
        }],
    },

    {
        key: 'fmovies4u',
        label: 'Fmovies4U',
        sourceFile: 'fmovies4u',
        proxyParam: 'fm4u',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        cdnHeaders: [{
            pattern: /fmfau\.com/i,
            headers: {
                Referer: 'https://fmfau.com/',
                Origin: 'https://fmfau.com',
            },
        }],
    },

    {
        key: 'framextv',
        label: 'FrameXTV',
        sourceFile: 'framextv',
        proxyParam: 'fxt',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        cdnHeaders: [{
            pattern: /framextv\.cc|framextv\.tech|dragonballzfans\.xyz|streamos\.top|workers\.dev|films365\.org/i,
            headers: {
                Referer: 'https://framextv.cc/',
                Origin: 'https://framextv.cc',
            },
        }],
    },

    {
        key: 'fsonline',
        label: 'FSOnline',
        sourceFile: 'fsonline',
        proxyParam: 'fo',
        timeout: 20000,
        retries: 1,
        jitter: 0,
        multiUrl: true,
        dedicated: true,
    },

    {
        key: 'fusionmovies',
        label: 'FusionMovies',
        sourceFile: 'fusionmovies',
        proxyParam: 'fmv',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        dedicated: true,
        cdnHeaders: [{
            pattern: /loadshare\.org/i,
            headers: {
                Referer: 'https://www4.fusionmovies.to/',
                Origin: 'https://www4.fusionmovies.to',
            },
        }],
    },

    {
        key: 'hdhub',
        label: 'HDHub',
        sourceFile: 'hdhub',
        proxyParam: 'hdh',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        dedicated: true,
    },

    {
        key: 'hicine',
        label: 'Hicine',
        sourceFile: 'hicine',
        proxyParam: 'hc',
        timeout: 30000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        dedicated: true,
    },

    {
        key: 'hexa',
        label: 'Hexa',
        sourceFile: 'hexa',
        proxyParam: 'hx',
        timeout: 30000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        cdnHeaders: [{
            pattern: /hexa\.su|flixer\.su/i,
            headers: {
                Referer: 'https://hexa.su/',
                Origin: 'https://hexa.su',
            },
        }],
    },

    {
        key: 'kickassanime',
        label: 'KickAssAnime',
        sourceFile: 'kickassanime',
        proxyParam: 'kaa',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        dedicated: true,
        cdnHeaders: [{
            pattern: /krussdomi\.com/i,
            headers: {
                Referer: 'https://kaa.lt/',
                Origin: 'https://kaa.lt',
            },
        }],
    },

    {
        key: 'hyper',
        label: 'Hyper',
        sourceFile: 'hyper',
        proxyParam: 'hyp',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        cdnHeaders: [{
            pattern: /hakunaymatata\.com/i,
            headers: {
                Referer: 'https://mzfi.me/',
                Origin: 'https://mzfi.me',
            },
        }],
    },

    {
        key: 'kisskh',
        label: 'KissKH',
        sourceFile: 'kisskh',
        proxyParam: 'kk',
        timeout: 30000,
        jitter: 500,
        retries: 1,
        dedicated: true,
    },

    {
        key: 'lime',
        label: 'Lime',
        sourceFile: 'lime',
        proxyParam: 'lm2',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        cdnHeaders: [{
            pattern: /lime\.sarl|scrapethisalldaystillwontfixyourtrashysite\.lol/i,
            headers: {
                Referer: 'https://lime.sarl/',
                Origin: 'https://lime.sarl',
            },
        }],
    },

    {
        key: 'lmscript',
        label: 'LMScript',
        sourceFile: 'lmscript',
        proxyParam: 'lmsc',
        timeout: 20000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        dedicated: true,
    },

    {
        key: 'lookmovie',
        label: 'LookMovie',
        sourceFile: 'lookmovie',
        proxyParam: 'lm',
        timeout: 20000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        dedicated: true,
        verifyHeaders: {
            'Accept-Language': 'en-US,en;q=0.9',
        },
    },

    {
        key: 'meowtv',
        label: 'MeowTV',
        sourceFile: 'meowtv',
        proxyParam: 'mtv',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        cdnHeaders: [{
            pattern: /meowtv\.ru/i,
            headers: {
                Referer: 'https://meowtv.ru/',
                Origin: 'https://meowtv.ru',
            },
        }],
    },

    {
        key: 'movenerds',
        label: 'MoverNerds',
        sourceFile: 'movenerds',
        proxyParam: 'mnr',
        timeout: 30000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        dedicated: true,
        cdnHeaders: [{
            pattern: /movenerds\.space/i,
            headers: {
                Referer: 'https://movenerds.space/',
                Origin: 'https://movenerds.space',
            },
        }],
    },

    {
        key: 'movienerds',
        label: 'MovieNerds',
        sourceFile: 'movienerds',
        proxyParam: 'mvi',
        timeout: 35000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
    },

    {
        key: 'movy',
        label: 'Movy',
        sourceFile: 'movy',
        proxyParam: 'mv',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        dedicated: true,
        cdnHeaders: [{
            pattern: /wecollege\.net|movy\.sx|goldenkite\.top/i,
            headers: {
                Referer: 'https://www.movy.sx/',
                Origin: 'https://www.movy.sx',
            },
        }],
    },

    {
        key: 'mynimeku',
        label: 'Mynimeku',
        sourceFile: 'mynimeku',
        proxyParam: 'mnk',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        dedicated: true,
    },

    {
        key: 'netmirror',
        label: 'NetMirror',
        sourceFile: 'netmirror',
        proxyParam: 'nm',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        cdnHeaders: [{
            pattern: /hakunaymatata\.com|mzfi\.me|netmirror\.gold/i,
            headers: {
                Referer: 'https://mzfi.me/',
                Origin: 'https://mzfi.me',
            },
        }],
    },

    {
        key: 'netplayz',
        label: 'NetPlayz',
        sourceFile: 'netplayz',
        proxyParam: 'npz',
        timeout: 30000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        cdnHeaders: [{
            pattern: /fcxmb\.com|hscow\.com/i,
            headers: {
                Referer: 'https://netplayz.icu/',
                Origin: 'https://netplayz.icu',
            },
        }],
    },

    {
        key: 'pengu',
        label: 'Pengu',
        sourceFile: 'pengu',
        proxyParam: 'pg',
        timeout: 25000,
        jitter: 500,
        retries: 1,
        multiUrl: true,
        disabled: false,
    },

    {
        key: 'play4u',
        label: 'Play4u',
        sourceFile: 'play4u',
        proxyParam: 'p4u',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        cdnHeaders: [{
            pattern: /play4u\.org/i,
            headers: {
                Referer: 'https://play4u.org/',
                Origin: 'https://play4u.org',
            },
        }],
    },

    {
        key: 'purstream',
        sourceFile: 'purstream',
        label: 'Purstream',
        proxyParam: 'ps',
        timeout: 20000,
        jitter: 500,
        retries: 2,
        dedicated: true,
    },

    {
        key: 'reanime',
        label: 'ReAnime',
        sourceFile: 'reanime',
        proxyParam: 'rea',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        dedicated: true,
        cdnHeaders: [{
            pattern: /flixcloud\.cc/i,
            headers: {
                Referer: 'https://flixcloud.cc/',
                Origin: 'https://flixcloud.cc',
            },
        }],
    },

    {
        key: 'rivestream',
        label: 'RiveStream',
        sourceFile: 'rivestream',
        proxyParam: 'rs',
        timeout: 30000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
    },

    {
        key: 'showbox',
        label: 'FEB', // while technically showbox.media, almost all providers call it feb
        sourceFile: 'showbox',
        proxyParam: 'sbx',
        timeout: 30000,
        jitter: 500,
        retries: 1,
        multiUrl: true,
    },

    {
        key: 'stardusty',
        label: 'Stardusty',
        sourceFile: 'stardusty',
        proxyParam: 'std',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        cdnHeaders: [{
            pattern: /stardusty\.net|hscow\.com|fcxmb\.com|planetaryodyssey\.xyz/i,
            headers: {
                Referer: 'https://stardusty.net/',
                Origin: 'https://stardusty.net',
            },
        }],
    },

    {
        key: 'streamrip',
        label: 'Streamrip',
        sourceFile: 'streamrip',
        proxyParam: 'srip',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        cdnHeaders: [{
            pattern: /streamrip\.fun/i,
            headers: {
                Referer: 'https://streamrip.fun/',
                Origin: 'https://streamrip.fun',
            },
        }],
    },

    {
        key: 'subsl',
        label: 'SubSL',
        sourceFile: 'subsl',
        proxyParam: 'sbl',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
    },

    {
        key: 'subzero',
        label: 'SubZero',
        sourceFile: 'subzero',
        proxyParam: 'sz',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        cdnHeaders: [{
            pattern: /subzero\.pw|shegu\.net/i,
            headers: {
                Referer: 'https://subzero.pw/',
                Origin: 'https://subzero.pw',
            },
        }],
    },

    {
        key: 'taroflix',
        label: 'TaroFlix',
        sourceFile: 'taroflix',
        proxyParam: 'tf',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        cdnHeaders: [{
            pattern: /starkio\.cyou|taroflix\.net|workers\.dev/i,
            headers: {
                Referer: 'https://taroflix.net/',
                Origin: 'https://taroflix.net',
            },
        }],
    },

    {
        key: 'tattooin',
        label: 'Tattooin',
        sourceFile: 'tattooin',
        proxyParam: 'tt',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        dedicated: true,
    },

    {
        key: 'streamlyfun',
        label: 'StreamlyFun',
        sourceFile: 'streamlyfun',
        proxyParam: 'sf',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        cdnHeaders: [{
            pattern: /streamlyfun\.in|streamly-.*\.b-cdn\.net/i,
            headers: {
                Referer: 'https://www.streamlyfun.in/',
                Origin: 'https://www.streamlyfun.in',
            },
        }],
    },

    {
        key: 'thugtv',
        label: 'ThugTV',
        sourceFile: 'thugtv',
        proxyParam: 'tv',
        timeout: 30000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        cdnHeaders: [{
            pattern: /thugtv\.online|fcxmb\.com|hscow\.com/i,
            headers: {
                Referer: 'https://thugtv.online/',
                Origin: 'https://thugtv.online',
            },
        }],
    },

    {
        key: 'todaytvseries',
        label: 'TodayTVSeries',
        sourceFile: 'todaytvseries',
        proxyParam: 'tts',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
    },

    {
        key: 'toonix',
        label: 'Toonix',
        sourceFile: 'toonix',
        proxyParam: 'tnx',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        dedicated: true,
        cdnHeaders: [{
            pattern: /toonix\.bond/i,
            headers: {
                Referer: 'https://toonix.bond/',
                Origin: 'https://toonix.bond',
            },
        }],
    },

    {
        key: 'torrentio',
        label: 'Torrentio',
        sourceFile: 'torrentio',
        proxyParam: 'tio',
        timeout: 30000,
        jitter: 500,
        retries: 1,
        multiUrl: true,
        cdnHeaders: [{
            pattern: /torrentio\.to|fcxmb\.com/i,
            headers: {
                Referer: 'https://stream.vidplay.to/',
                Origin: 'https://stream.vidplay.to',
            },
        }],
    },

    {
        key: 'vegamovies',
        label: 'Vegamovies',
        sourceFile: 'vegamovies',
        proxyParam: 'vmv',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        dedicated: true,
        cdnHeaders: [{
            pattern: /vegamovies\.com|downloads\.googleusercontent\.com/i,
            headers: {
                Referer: 'https://vegamovies.com/',
                Origin: 'https://vegamovies.com',
            },
        }],
    },

    {
        key: 'vidapi',
        label: 'VidAPI',
        sourceFile: 'vidapi',
        proxyParam: 'va',
        timeout: 25000,
        jitter: 500,
        retries: 1,
        multiUrl: true,
    },

    {
        key: 'vidlink',
        label: 'Vidlink',
        sourceFile: 'vidlink',
        proxyParam: 'vl',
        timeout: 20000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        dedicated: true,
    },

    {
        key: 'vidly',
        label: 'Vidly',
        sourceFile: 'vidly',
        proxyParam: 'vdly',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        cdnHeaders: [{
            pattern: /rousav\.tech|hakunaymatata\.com|johndoesdmc\.workers\.dev|vidly\.pro/i,
            headers: {
                Referer: 'https://vidly.pro/',
                Origin: 'https://vidly.pro',
            },
        }],
    },

    {
        key: 'vidsrcmov',
        label: 'VidSrc',
        sourceFile: 'vidsrcmov',
        proxyParam: 'vsm',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
    },

    {
        key: 'vidy',
        label: 'Vidy',
        sourceFile: 'vidy',
        proxyParam: 'vy',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        cdnHeaders: [{
            pattern: /wecollege\.net|vidy\.st/i,
            headers: {
                Referer: 'https://www.vidy.st/',
                Origin: 'https://www.vidy.st',
            },
        }],
    },

    {
        key: 'vidzee',
        label: 'VidZee',
        sourceFile: 'vidzee',
        proxyParam: 'vz',
        timeout: 20000,
        sourcesTimeout: 10000,
        jitter: 400,
        retries: 3,
        dedicated: true,
        verifyHeaders: {
            Accept: '/',
            'Accept-Language': 'en-US,en;q=0.9',
            Referer: 'https://player.vidzee.wtf',
            Origin: 'https://player.vidzee.wtf',
        },
    },

    {
        key: 'vumeto',
        label: 'Vumeto',
        sourceFile: 'vumeto',
        proxyParam: 'vmt',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        cdnHeaders: [{
            pattern: /vumeto\.live|youcantkillme-bowmanfromcodbo1\.world|mlcoxn\.com/i,
            headers: {
                Referer: 'https://player.vumeto.live/',
                Origin: 'https://player.vumeto.live',
            },
        }],
    },

    {
        key: 'watchout',
        label: 'Watchout',
        sourceFile: 'watchout',
        proxyParam: 'wo',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
    },

    {
        key: 'willow',
        label: 'Willow',
        sourceFile: 'willow',
        proxyParam: 'wl',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
        cdnHeaders: [{
            pattern: /hscow\.com|downloadwella\.com|willowmovies\.com/i,
            headers: {
                Referer: 'https://willowmovies.com/',
                Origin: 'https://willowmovies.com',
            },
        }],
    },

    {
        key: 'yastream',
        label: 'YaStream',
        sourceFile: 'yastream',
        proxyParam: 'ya',
        timeout: 25000,
        jitter: 500,
        retries: 2,
        multiUrl: true,
    },

    {
        key: 'xpass',
        label: 'XPass',
        sourceFile: 'xpass',
        proxyParam: 'xpass',
        timeout: 50000,
        jitter: 500,
        retries: 1,
        multiUrl: true,
    },

];

export const HEALTH_PROBE_ID = '155';
export const SOURCE_MAP = Object.fromEntries(SOURCES.map(s => [s.key, s]));
export const DEDICATED_SOURCES = SOURCES.filter(s => s.dedicated);
export const AGGREGATOR_SOURCES = SOURCES.filter(s => !s.dedicated);
export default SOURCES;