import { EATERIES } from "./food";
import { AVENUES, STREETS, XS, ZS, VENUES, type Venue } from "./layout";

/** What the people of Vela Bay say, and how they decide what to say to the player. */

export type Role = "stroller" | "shopper" | "commuter" | "jogger" | "photographer" | "chatter" | "bench" | "sunbather" | "workout" | "dancer" | "spectator" | "clerk" | "diner";
export type Tone = "chill" | "hype" | "startled";

const LINES: Record<Role, readonly string[]> = {
  clerk: ["Everything on the wall is for sale. Except the wall.", "Boxes by the counter, long guns behind me.", "The shotgun kicks. Lean into it.", "Vests are on the left. You look like you need one."],
  diner: ["Get the special. Trust me.", "I came in for a coffee two hours ago.", "Don't talk to me until this plate is empty.", "Best table in Vela Bay, right here."],
  stroller: ["This light never gets old.", "Taking the long way to the water tonight.", "Mind the crossing by the ring road, drivers fly through there.", "You from around here? Nice jacket."],
  shopper: ["Vela Records had a whole crate of new vinyl.", "I came out for bread. I have four bags.", "Casa Luna is doing half price till seven."],
  commuter: ["Thirty-second floor, no lift today. Don't ask.", "If my boss calls, you never saw me.", "I walk because the traffic is worse than my job."],
  jogger: ["Can't stop, I'll seize up!", "Six down, four to go!", "Sea air makes it nearly fun!"],
  photographer: ["Hold still, the light is perfect.", "The wheel lines up with the sun from right here.", "One more roll, then I'm done. Probably."],
  chatter: ["We're deciding between tacos and more tacos.", "Everyone ends up at Pier 21 eventually.", "Pull up a bit of pavement, join us."],
  bench: ["Best seat in the city and it's free.", "I've been watching that gull steal chips for an hour.", "Sit down, the view's doing all the work."],
  sunbather: ["Five more minutes. I said that an hour ago.", "You're blocking my sun, friend.", "Wake me if the tide gets here."],
  workout: ["Forty-nine... fifty! Who's next?", "No ceiling, no mirrors, no excuses!", "Drop in, we're only on round two!"],
  dancer: ["Feel that bass in the boards?", "Stick around, the next track is the good one!", "Loosen up, nobody's judging!"],
  spectator: ["They're out here every evening.", "I can't do that. I've tried."],
};

export const SAY = {
  startled: ["Hey! Pavement's for people!", "Whoa, whoa, whoa!", "Eyes up, maniac!", "Is that thing out of control?!", "Use the road!"],
  hurt: ["Agh, my leg!", "You hit me!", "Somebody get that number plate!", "I need to sit down... I am sitting down."],
  witness: ["Did you see that?!", "Somebody call an ambulance!", "Get off the street!", "That driver's lost it!"],
  horn: ["Alright, I heard you!", "It's a horn, not a magic wand.", "Yes, yes, lovely car."],
  fight: ["Wrong person, pal!", "Oh, you want some?", "Come on then!", "You picked the wrong street!"],
  friend: ["Get off them!", "That's my friend!", "Two of us now. Still keen?"],
  yield: ["Okay, okay! You win!", "Enough! I'm done!", "Alright! I'm going!"],
  hands: ["Easy! Hands are up, look!", "Whatever you want, just don't shoot.", "I've got nothing. Please."],
  gunfire: ["Gun! Run!", "Get down! Shots!", "Everybody run!"],
  film: ["I'm getting all of this.", "Nobody's going to believe me.", "This is going straight online."],
  body: ["Oh no. Is he breathing?", "Hello? Can you hear me?", "Somebody ring an ambulance!"],
  help: ["Easy, I've got you.", "Take it slow. Anything broken?", "Come on, up you get."],
  gun: ["Is that a gun?!", "I don't want any trouble.", "Okay. I'm leaving. Slowly."],
  honked: ["I'm walking here!", "Alright, alright, I'm going!", "Lay off the horn!"],
  fire: ["It's going to blow!", "Get away from that car!"],
  admire: ["Now that is a paint job.", "Slow down, let me get a picture of that!", "Somebody's having a good year."],
  dodged: ["Are you trying to kill me?!", "That was my last life!", "Learn to drive!", "Did you SEE that?!"],
  again: ["You again! Stay back!", "That's the one! That's him!", "Not today. Not you."],
  hello: ["Good to see you, Dario!", "There he is!", "Evening, Dario!"],
  bumped: ["Whoa, mind out.", "Sorry! Wait, that was you.", "Careful there."],
  barged: ["Hey! Watch where you're running!", "Oof! What's the rush?!", "You nearly had me over!"],
  bumpedAgain: ["That's twice now.", "Seriously? Plenty of pavement!", "Do that once more. Go on."],
} satisfies Record<string, readonly string[]>;

export interface Listener {
  role: Role;
  post: number;
  mood: number;
  /** How many times they have spoken with the player. */
  met: number;
  x: number;
  z: number;
  prop?: string;
}

export interface Reply {
  text: string;
  tone: Tone;
  /** Something they point at while they say it. */
  at: Venue | null;
}

const near = (v: number, list: readonly number[], names: readonly string[]): string => names[list.reduce((b, q, i) => (Math.abs(q - v) < Math.abs(list[b] - v) ? i : b), 0)];

/** "on Union St by Laurel Ave, two blocks that way" */
function whereabouts(v: Venue, x: number, z: number): string {
  // Blocks as people count them: streets crossed on the way.
  const crossed = (lines: readonly number[], a: number, b: number): number => lines.filter((l) => l > Math.min(a, b) && l < Math.max(a, b)).length;
  const d = Math.hypot(v.x - x, v.z - z), blocks = crossed(XS, v.x, x) + crossed(ZS, v.z, z);
  const far = d < 45 ? "right over there" : blocks <= 1 ? "a block that way" : `${["two", "three", "four", "five", "six"][blocks - 2] ?? blocks} blocks that way`;
  return `on ${near(v.z, ZS, STREETS)} by ${near(v.x, XS, AVENUES)}, ${far}`;
}

const closest = (kind: Venue["kind"], x: number, z: number): Venue =>
  VENUES.filter((v) => v.kind === kind).reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a));

/** Picks lines without repeating what was said a moment ago, by anyone. */
export class Voices {
  private readonly recent: string[] = [];

  constructor(private readonly rnd: () => number) {}

  pick(list: readonly string[]): string {
    const fresh = list.filter((l) => !this.recent.includes(l)), from = fresh.length ? fresh : list;
    const line = from[Math.floor(this.rnd() * from.length)];
    this.recent.push(line);
    if (this.recent.length > 14) this.recent.shift();
    return line;
  }

  chat(role: Role): string {
    return this.pick(LINES[role]);
  }

  /** Answer the player: first what is on their mind about him, then small talk, then something useful. */
  reply(a: Listener, player: { hp: number; armed: boolean }): Reply {
    const plain = (text: string, tone: Tone = "chill"): Reply => ({ text, tone, at: null });
    if (a.mood < -0.3) return plain(this.pick(["Leave me alone.", "I saw what you did.", "Please, just go."]), "startled");
    if (a.post >= 0) {
      const food = EATERIES[VENUES[a.post].id];
      return plain(this.pick(food ? food.greeting : LINES.clerk));
    }
    if (player.armed) return plain(this.pick(["Put that away and we'll talk.", "I don't chat with people holding those.", "Why is that out? Put it away."]), "startled");
    const food = closest("food", a.x, a.z), guns = closest("guns", a.x, a.z);
    if (player.hp < 50) return { text: `You look rough. Get a proper meal at ${food.name}, ${whereabouts(food, a.x, a.z)}.`, tone: "chill", at: food };
    if (a.prop === "smoke" && a.met % 2 === 0) return plain(this.pick(["Last one. I said that yesterday as well.", "Got a light? Never mind, found it.", "Don't tell my doctor you saw me.", "Quitting is easy. I've done it six times."]));
    if (a.met === 0) return plain(this.chat(a.role));
    switch (a.met % 4) {
      case 1: return { text: `Hungry? ${food.name} is ${whereabouts(food, a.x, a.z)}.`, tone: "chill", at: food };
      case 2: return plain(this.chat(a.role));
      case 3: return { text: `If you need Vela Arms, there's one ${whereabouts(guns, a.x, a.z)}.`, tone: "chill", at: guns };
      default: return plain(this.pick(["You're good company, you know that?", "Alright, I should get on. Take care, Dario.", "Say hi if you see me around."]));
    }
  }
}
