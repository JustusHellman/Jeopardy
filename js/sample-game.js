// A ready-made demo game so there's something to play right away.
// Its pictures and sounds are generated here, so no files are needed.
import { uid } from './util.js';
import { putMedia, saveGame } from './db.js';

export const DEFAULT_SETTINGS = {
  currency: '$',
  dailyDoubles: true,
  ddPerRound: [1, 2, 2],      // how many random Daily Doubles per round (if none are marked by hand)
  finalRound: true,
  finalLowAllowed: false,      // players with 0 or less may also play Final
  finalMinWager: 1000,         // ...and everyone may wager at least this much in Final (if they have less)
  negativeScores: true,
  buzzMode: 'classic',         // 'classic' = TV rules (fastest buzz only, re-open after a wrong answer); 'queue' = everyone lines up
  rebound: true,               // after a wrong answer, others get a chance
  lockoutMs: 250,              // penalty for buzzing early (the TV show uses ~0.25 s)
  fairnessMs: 400,             // buzzes arriving within this window are re-ordered by reaction time
  buzzSeconds: 0,              // countdown to buzz after arming (0 = off)
  answerSeconds: 0,            // countdown for the active player to answer (0 = off; the TV show uses about 5)
  finalSeconds: 30,
  lowestPicksNextRound: true,
  showJoinOnBoard: true,
  buzzSoundOn: 'both',         // where personal buzzer sounds play: 'both' | 'phones' | 'board'
  sfx: true,                   // buzz / correct / wrong / time's-up sounds on the board
};

export function emptyGame(title = 'Untitled game') {
  return {
    id: uid(), title, created: Date.now(),
    settings: { ...DEFAULT_SETTINGS },
    rounds: [emptyRound('Jeopardy!', 200), emptyRound('Double Jeopardy!', 400)],
    final: { category: '', prompt: [{ type: 'text', text: '' }], answer: [{ type: 'text', text: '' }] },
  };
}
export function emptyRound(name, base = 200, cats = 6, rows = 5) {
  return {
    name,
    categories: Array.from({ length: cats }, () => ({
      name: '',
      clues: Array.from({ length: rows }, (_, i) => emptyClue(base * (i + 1))),
    })),
  };
}
export const emptyClue = value => ({ value, prompt: [{ type: 'text', text: '' }], answer: [{ type: 'text', text: '' }] });

const T = text => [{ type: 'text', text }];
const C = (value, q, a, extra = {}) => ({ value, prompt: T(q), answer: T(a), ...extra });

function svgBlob(svg) { return new Blob([svg], { type: 'image/svg+xml' }); }
const flag = (w, h, body) => svgBlob(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w * 40}" height="${h * 40}">${body}</svg>`);

// Make a little WAV file from a list of [frequency, seconds] notes.
function tones(notes, vol = 0.35) {
  const rate = 22050;
  const total = notes.reduce((a, n) => a + n[1], 0);
  const len = Math.floor(total * rate);
  const buf = new ArrayBuffer(44 + len * 2);
  const v = new DataView(buf);
  const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + len * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, len * 2, true);
  let o = 44, t0 = 0;
  for (const [f, d] of notes) {
    const n = Math.floor(d * rate);
    for (let i = 0; i < n; i++) {
      const env = Math.min(1, i / 400, (n - i) / 800);
      const s = f ? Math.sin(2 * Math.PI * f * i / rate) * env * vol : 0;
      v.setInt16(o, s * 32767, true); o += 2;
    }
    t0 += n;
  }
  return new Blob([buf], { type: 'audio/wav' });
}

export async function createSampleGame() {
  const img = {
    japan: await putMedia(flag(3, 2, '<rect width="3" height="2" fill="#fff"/><circle cx="1.5" cy="1" r=".6" fill="#bc002d"/>')),
    swiss: await putMedia(flag(2, 2, '<rect width="2" height="2" fill="#d52b1e"/><rect x=".8" y=".35" width=".4" height="1.3" fill="#fff"/><rect x=".35" y=".8" width="1.3" height=".4" fill="#fff"/>')),
    finland: await putMedia(flag(18, 11, '<rect width="18" height="11" fill="#fff"/><rect x="5" width="3" height="11" fill="#003580"/><rect y="4" width="18" height="3" fill="#003580"/>')),
    shape: await putMedia(svgBlob('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="400" height="400"><polygon points="50,5 95,30 95,70 50,95 5,70 5,30" fill="#f5c542" stroke="#fff" stroke-width="3"/></svg>')),
    clock: await putMedia(svgBlob('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="400" height="400"><circle cx="50" cy="50" r="45" fill="#fff" stroke="#222" stroke-width="4"/><line x1="50" y1="50" x2="50" y2="18" stroke="#222" stroke-width="4" stroke-linecap="round"/><line x1="50" y1="50" x2="72" y2="50" stroke="#222" stroke-width="5" stroke-linecap="round"/><circle cx="50" cy="50" r="3"/></svg>')),
  };
  const snd = {
    beeps: await putMedia(tones([[880, .2], [0, .25], [880, .2], [0, .25], [880, .2], [0, .25], [880, .2], [0, .3]])),
    scale: await putMedia(tones([262, 294, 330, 349, 392, 440, 494, 523].map(f => [f, .28]))),
    twinkle: await putMedia(tones([[262, .35], [262, .35], [392, .35], [392, .35], [440, .35], [440, .35], [392, .6]])),
  };

  const game = {
    id: uid(), title: 'Demo Night: Family Edition', created: Date.now(),
    settings: { ...DEFAULT_SETTINGS },
    rounds: [
      {
        name: 'Jeopardy!',
        categories: [
          { name: 'Animal Kingdom', clues: [
            C(200, 'This black-and-white bear eats almost nothing but bamboo.', 'What is a giant panda?'),
            C(400, 'A group of crows is called a "murder"; a group of these birds is a "parliament".', 'What are owls?'),
            C(600, 'This deep-sea creature has the largest eyes in the animal kingdom, each about the size of a dinner plate.', 'What is the giant (or colossal) squid?'),
            C(800, 'A tardigrade is also known by this cuddly nickname.', 'What is a water bear?'),
            C(1000, 'The only mammals capable of true flight.', 'What are bats?'),
          ] },
          { name: 'Picture This', clues: [
            { value: 200, prompt: [{ type: 'text', text: 'Name the country.' }, { type: 'image', media: img.japan }], answer: T('What is Japan?') },
            { value: 400, prompt: [{ type: 'text', text: 'Name the country.' }, { type: 'image', media: img.swiss }], answer: T('What is Switzerland?') },
            { value: 600, prompt: [{ type: 'text', text: 'This shape has how many sides?' }, { type: 'image', media: img.shape }], answer: T('What is 6 (a hexagon)?') },
            { value: 800, prompt: [{ type: 'text', text: 'Name the Nordic country.' }, { type: 'image', media: img.finland }], answer: T('What is Finland?') },
            { value: 1000, prompt: [{ type: 'text', text: 'What time is shown, using the 24-hour clock, if it’s the afternoon?' }, { type: 'image', media: img.clock }], answer: T('What is 15:00?') },
          ] },
          { name: 'Name That Sound', clues: [
            { value: 200, prompt: [{ type: 'text', text: 'How many beeps do you hear?' }, { type: 'audio', media: snd.beeps, autoplay: true }], answer: T('What is 4?') },
            { value: 400, prompt: [{ type: 'text', text: 'This sequence of 8 notes is called a…' }, { type: 'audio', media: snd.scale, autoplay: true }], answer: T('What is a (major) scale / an octave?') },
            { value: 600, prompt: [{ type: 'text', text: 'Name this nursery rhyme.' }, { type: 'audio', media: snd.twinkle, autoplay: true }], answer: T('What is "Twinkle, Twinkle, Little Star"?') },
            { value: 800, prompt: [{ type: 'text', text: 'Name this 1987 hit song.' }, { type: 'youtube', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', start: 43, end: 58 }], answer: T('What is "Never Gonna Give You Up" (Rick Astley)?') },
            C(1000, 'The "A" that orchestras tune to vibrates at this many hertz.', 'What is 440?'),
          ] },
          { name: 'Food & Drink', clues: [
            C(200, 'Guacamole is made mostly from this fruit.', 'What is avocado?'),
            C(400, 'Sweden celebrates this pastry’s own day on October 4th.', 'What is the cinnamon bun (kanelbulle)?'),
            C(600, 'The world’s most expensive spice by weight comes from a crocus flower.', 'What is saffron?'),
            C(800, 'This Italian dessert’s name means "pick me up".', 'What is tiramisu?'),
            C(1000, 'Wasabi served in most restaurants is actually mostly this, dyed green.', 'What is horseradish?'),
          ] },
          { name: 'Space', clues: [
            C(200, 'The planet known as the Red Planet.', 'What is Mars?'),
            C(400, 'The first person to walk on the Moon.', 'Who is Neil Armstrong?'),
            C(600, 'The largest planet in our solar system.', 'What is Jupiter?'),
            C(800, 'Light from the Sun takes about this many minutes to reach Earth.', 'What is 8?'),
            C(1000, 'Pluto was reclassified as this in 2006.', 'What is a dwarf planet?'),
          ] },
          { name: 'Words', clues: [
            C(200, 'A word that reads the same backwards, like "racecar".', 'What is a palindrome?'),
            C(400, 'The longest English word without a true vowel (only the "y").', 'What is "rhythms"?'),
            C(600, 'The "interrobang" combines an exclamation mark with this punctuation mark.', 'What is a question mark?'),
            C(800, 'The fear of long words is "hippopotomonstrosesquippedalio-" this.', 'What is phobia?'),
            C(1000, 'This sentence uses every letter: "The quick brown fox jumps over the lazy ___".', 'What is dog?'),
          ] },
        ],
      },
      {
        name: 'Double Jeopardy!',
        categories: [
          { name: 'Geography', clues: [
            C(400, 'The longest river in Africa.', 'What is the Nile?'),
            C(800, 'The capital of Australia.', 'What is Canberra?'),
            C(1200, 'The Atlantic and Indian Oceans officially meet at Cape Agulhas in this country.', 'What is South Africa?'),
            C(1600, 'Lake Vänern is the largest lake in this country.', 'What is Sweden?'),
            C(2000, 'The smallest country in the world by area.', 'What is Vatican City?'),
          ] },
          { name: 'Movies', clues: [
            C(400, '"To infinity and beyond!"', 'What is Toy Story?'),
            C(800, 'The ship in Titanic set sail from this English port.', 'What is Southampton?'),
            C(1200, '"Life, uh, finds a way" is a famous line from this 1993 dinosaur film.', 'What is Jurassic Park?'),
            C(1600, 'Frozen’s Elsa sings this song while building an ice palace.', 'What is "Let It Go"?'),
            C(2000, 'The director of Jaws, E.T., and Jurassic Park.', 'Who is Steven Spielberg?'),
          ] },
          { name: 'Science', clues: [
            C(400, 'H₂O is the chemical formula for this.', 'What is water?'),
            C(800, 'The hardest natural substance.', 'What is diamond?'),
            C(1200, 'The powerhouse of the cell.', 'What is the mitochondrion?'),
            C(1600, 'Au is the chemical symbol for this element.', 'What is gold?'),
            C(2000, 'The speed of sound is roughly this many metres per second.', 'What is 343?'),
          ] },
          { name: 'History', clues: [
            C(400, 'The Berlin Wall fell in this year.', 'What is 1989?'),
            C(800, 'Vikings came mostly from these three modern countries.', 'What are Norway, Denmark and Sweden?'),
            C(1200, 'The first emperor of Rome.', 'Who is Augustus?'),
            C(1600, 'This ship sank in Stockholm on its maiden voyage in 1628.', 'What is the Vasa?'),
            C(2000, 'The Great Pyramid of Giza was built for this pharaoh.', 'Who is Khufu (Cheops)?'),
          ] },
          { name: 'Sports', clues: [
            C(400, 'The number of players on a football (soccer) team on the field.', 'What is 11?'),
            C(800, 'Björn Borg won Wimbledon this many times in a row.', 'What is 5?'),
            C(1200, 'The Olympic rings have this many colours, plus the white background.', 'What is 5?'),
            C(1600, 'In bowling, three strikes in a row.', 'What is a turkey?'),
            C(2000, 'The country that has won the most FIFA World Cups.', 'What is Brazil?'),
          ] },
          { name: 'Potpourri', clues: [
            C(400, 'The number of keys on a standard piano.', 'What is 88?'),
            C(800, 'The colour you get by mixing blue and yellow.', 'What is green?'),
            C(1200, 'This Swedish company makes flat-pack furniture.', 'What is IKEA?'),
            C(1600, 'The opposite of "nocturnal".', 'What is diurnal?'),
            C(2000, 'The number of bones in the adult human body.', 'What is 206?'),
          ] },
        ],
      },
    ],
    final: {
      category: 'Famous Inventions',
      prompt: T('Patented in 1876, its inventor reportedly first said "Mr. Watson, come here, I want to see you."'),
      answer: T('What is the telephone?'),
    },
  };
  return saveGame(game);
}
