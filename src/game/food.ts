/** What the restaurants sell, and what each dish does for whoever eats it. */
import type { VenueId } from "./layout";

export type DishId =
  | "burger" | "hotdog" | "fishchips" | "fries" | "shake" | "cola"
  | "butterchicken" | "chole" | "biryani" | "samosa" | "lassi" | "chai"
  | "margherita" | "spaghetti" | "caprese" | "tiramisu" | "espresso" | "limonata"
  | "ramen" | "sushi" | "gyoza" | "mochi" | "matcha" | "yuzu";

export interface Dish {
  id: DishId;
  name: string;
  blurb: string;
  price: number;
  /** Condition given back straight away. */
  heal: number;
  /** Seconds of quicker recovery, and of quicker feet. */
  fed: number;
  energy: number;
  kind: "food" | "drink";
  /** Fresh off the heat. */
  hot: boolean;
  /** How it is eaten: from the hand, out of a cup, or off a plate. */
  held: "hand" | "cup" | "plate";
}

const dish = (id: DishId, name: string, price: number, heal: number, fedMin: number, energy: number, held: Dish["held"], hot: boolean, blurb: string): Dish => ({
  id, name, price, heal, fed: fedMin * 60, energy, kind: held === "cup" ? "drink" : "food", hot, held, blurb,
});

export interface Eatery {
  cuisine: string;
  /** Second line of the sign. */
  line: string;
  motto: string;
  /** Interface and neon colour, then the colours of the building. */
  accent: string;
  wall: string;
  trim: string;
  tile: string;
  room: string;
  floor: readonly [string, string];
  seat: string;
  uniform: string;
  /** The dish on the roof. */
  mascot: DishId;
  menu: readonly Dish[];
  greeting: readonly string[];
  goodbye: readonly string[];
}

export const EATERIES: Partial<Record<VenueId, Eatery>> = {
  pier: {
    cuisine: "Burgers and seafood", line: "BURGERS  ·  SEAFOOD  ·  SHAKES", motto: "FRESH OFF THE FLAT TOP", accent: "#ff7a5c",
    wall: "#e9f0ec", trim: "#1f6f7a", tile: "#2b98a3", room: "#cfe3df", floor: ["#f1ede2", "#23383c"], seat: "#d8432f", uniform: "#d8432f", mascot: "burger",
    menu: [
      dish("burger", "Pier burger", 14, 55, 5, 0, "hand", true, "Double beef, melted cheddar, pickles and a toasted bun. Needs both hands."),
      dish("fishchips", "Fish and chips", 16, 60, 6, 0, "plate", true, "This morning's catch in crisp batter, with chips, lemon and mushy peas."),
      dish("hotdog", "Boardwalk dog", 8, 35, 3, 0, "hand", true, "Grilled sausage, mustard, and onions fried until they give up."),
      dish("fries", "Skinny fries", 6, 20, 2, 0, "hand", true, "Salted while they're still loud."),
      dish("shake", "Strawberry shake", 7, 15, 0, 75, "cup", false, "Three scoops, whipped cream and a cherry nobody shares."),
      dish("cola", "Iced cola", 4, 5, 0, 60, "cup", false, "Mostly ice, entirely necessary."),
    ],
    greeting: ["Burger's the thing here. Always was.", "Fish came in this morning.", "Order at the counter, sit where you like."],
    goodbye: ["Watch the gulls out there.", "Enjoy it. Come back hungry."],
  },
  tandoor: {
    cuisine: "Indian kitchen", line: "TANDOOR  ·  CURRY  ·  CHAI", motto: "BREAD FROM THE CLAY OVEN", accent: "#ffb02e",
    wall: "#7d2636", trim: "#e0a13a", tile: "#c2571f", room: "#8f3340", floor: ["#e2b778", "#5b1c25"], seat: "#d98b1f", uniform: "#d98b1f", mascot: "samosa",
    menu: [
      dish("butterchicken", "Butter chicken", 17, 70, 7, 0, "plate", true, "Charred chicken in tomato, butter and cream, with naan straight off the oven wall."),
      dish("biryani", "Chicken biryani", 15, 65, 6, 0, "plate", true, "Saffron rice sealed and steamed with spice, mint and fried onions."),
      dish("chole", "Chole bhature", 12, 55, 5, 0, "plate", true, "Slow dark chickpeas and two puffed, golden bhature. Eat them fast."),
      dish("samosa", "Samosa plate", 6, 28, 3, 0, "hand", true, "Potato, peas and cumin in a shell that shatters. Mint chutney on the side."),
      dish("lassi", "Mango lassi", 6, 18, 1, 75, "cup", false, "Thick, cold, and the colour of the sunset."),
      dish("chai", "Masala chai", 4, 8, 0, 120, "cup", true, "Ginger, cardamom, and enough sugar to jump-start a taxi."),
    ],
    greeting: ["Naan is two minutes away. It's always two minutes away.", "Mild, medium, or are you brave?", "Sit, sit. You look thin."],
    goodbye: ["Take a chai for the road next time.", "Go well. Eat again soon."],
  },
  luna: {
    cuisine: "Pizza and pasta", line: "PIZZA  ·  PASTA  ·  ESPRESSO", motto: "WOOD-FIRED SINCE FOREVER", accent: "#7fd08a",
    wall: "#efe2c6", trim: "#2f6b45", tile: "#2f6b45", room: "#e6d3b0", floor: ["#d9875a", "#b9643c"], seat: "#a8322a", uniform: "#f1ead9", mascot: "margherita",
    menu: [
      dish("margherita", "Pizza margherita", 15, 60, 6, 0, "hand", true, "Blistered crust, San Marzano tomato, milky mozzarella, basil. Nothing else."),
      dish("spaghetti", "Spaghetti al pomodoro", 14, 58, 6, 0, "plate", true, "Tossed in the pan, never spooned on top. Two meatballs, because we like you."),
      dish("caprese", "Caprese salad", 10, 32, 4, 20, "plate", false, "Tomato, mozzarella, basil, good oil. The quick, light one."),
      dish("tiramisu", "Tiramisu", 8, 25, 2, 60, "plate", false, "Coffee-soaked, cocoa-dusted, and gone in four spoonfuls."),
      dish("espresso", "Espresso", 4, 4, 0, 150, "cup", true, "Two sips. Then run."),
      dish("limonata", "Limonata", 5, 8, 0, 70, "cup", false, "Pressed lemons, mint and fizz."),
    ],
    greeting: ["The oven's at four hundred. So am I.", "No pineapple. Don't ask.", "Everything's half price till seven. It's never before seven."],
    goodbye: ["Ciao, ciao. Mind the step.", "Tell your friends. Tell your enemies about the other place."],
  },
  koi: {
    cuisine: "Ramen and sushi", line: "RAMEN  ·  SUSHI  ·  TEA", motto: "SLURP LOUDLY", accent: "#ff5d6c",
    wall: "#23272b", trim: "#c0392f", tile: "#3a4146", room: "#6e5138", floor: ["#8d7352", "#6d5539"], seat: "#2a2f33", uniform: "#1f2a44", mascot: "ramen",
    menu: [
      dish("ramen", "Tonkotsu ramen", 16, 65, 7, 0, "plate", true, "Eighteen-hour broth, springy noodles, pork belly and a soft egg."),
      dish("sushi", "Sushi plate", 19, 50, 5, 40, "plate", false, "Salmon, tuna and prawn over warm rice, with six cucumber rolls."),
      dish("gyoza", "Pork gyoza", 9, 35, 3, 0, "plate", true, "Six of them. Crisp underneath, steamed on top, gone in a minute."),
      dish("mochi", "Mochi trio", 7, 18, 2, 30, "hand", false, "Strawberry, matcha and black sesame. Soft as a good excuse."),
      dish("matcha", "Iced matcha", 6, 10, 0, 130, "cup", false, "Whisked to order, poured over milk and ice."),
      dish("yuzu", "Yuzu soda", 5, 8, 0, 75, "cup", false, "Sharp, cold and slightly smug."),
    ],
    greeting: ["Broth's been on since yesterday.", "Slurp. It's a compliment.", "Counter or booth, both are the best seat."],
    goodbye: ["Thank you. Come back when it rains.", "Finish the broth next time."],
  },
};

/** Recovery: points per second and the wait after being hurt, normally and when well fed. */
export const RECOVER = { rate: 7, wait: 5, fedRate: 14, fedWait: 2 } as const;
/** How much faster the player moves with energy. */
export const ENERGY_PACE = 1.22;
export const FED_MAX = 900;
export const ENERGY_MAX = 420;
/** Seconds the hero spends on what they ordered. */
export const MEAL = 4.6;
