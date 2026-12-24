import {
  api,
  block,
  page,
  placement,
  upload,
  type Page,
  type Place,
} from "./model";

// Small original screen prints for the optional project. Each drawing becomes
// editable, replaceable artwork through the same upload path as a writer's file.
export function printScene(n: number) {
  const canvas = document.createElement("canvas");
  canvas.width = 960;
  canvas.height = 540;
  const c = canvas.getContext("2d")!;
  const ink = "#182737",
    foam = "#fff0c9",
    ocean = "#305466",
    red = "#ce5437";
  const [sky, base, sun] = [
    ["#e99163", "#ffc982", foam],
    ["#407281", "#95c3bf", "#ffe1a2"],
    ["#35344e", "#b87b79", "#f49464"],
    ["#b44538", "#ffa85b", foam],
    ["#102e48", "#469397", "#f2d89b"],
    ["#5a4863", "#ff947b", "#ffcf85"],
  ][n % 6];
  let seed = 156 + n;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  function line(color: string, w: number, ...pts: number[]) {
    c.strokeStyle = color;
    c.lineWidth = w;
    c.beginPath();
    c.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
    c.stroke();
  }
  function poly(color: string, ...pts: number[]) {
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
    c.fill();
  }
  function disc(x: number, y: number, r: number, col: string) {
    c.fillStyle = col;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }
  const g = c.createLinearGradient(0, 0, 0, 390);
  g.addColorStop(0, sky);
  g.addColorStop(1, base);
  c.fillStyle = g;
  c.fillRect(0, 0, 960, 540);
  const x = [325, 670, 330, 550, 280, 700][n % 6];
  disc(x, 215, 140, sun);
  for (let i = 0; i < 14; i++) {
    const y = rand() * 220 + 70,
      k = rand() * 1100 - 120;
    poly(base + "85", k, y, k + 110, y - 9, k + 265, y, k + 60, y + 4);
  }
  for (let j = 0; j < 3; j++) {
    const pts = [0, 400];
    for (let i = 0; i <= 12; i++) {
      pts.push(i * 80, 330 + j * 24 - (rand() * 100 * Math.abs(6 - i)) / 4);
    }
    poly([ocean + "65", ocean + "aa", ocean][j], ...pts, 960, 400);
  }
  c.fillStyle = ocean;
  c.fillRect(0, 365, 960, 200);
  for (let i = 0; i < 380; i++) {
    const y = rand() * 180 + 365,
      l = rand() * 970;
    line(
      Math.abs(l - x) < rand() * 110
        ? sun
        : rand() < 0.43
          ? ink + "77"
          : base + "65",
      rand() * 5,
      l,
      y,
      l + rand() * 80,
      y,
    );
  }
  for (let i = 0; i < 8; i++) {
    const a = (n % 2 ? 220 : 420) + rand() * 160,
      b = rand() * 95 + 80;
    line(ink, 3, a - 14, b - 6, a, b, a + 10, b - 7);
  }
  function tower(a: number, y: number, scale: number) {
    c.save();
    c.translate(a, y);
    c.scale(scale, scale);
    poly(ink, -225, 75, -94, -12, 30, -23, 116, -5, 215, 75);
    poly(foam, -45, 0, -23, -219, 20, -219, 46, 0);
    poly(red, -37, -82, -32, -135, 31, -135, 37, -82);
    poly(ink + "99", 10, -219, 22, -219, 46, 0, 9, 0);
    line(ink, 12, -38, -213, 37, -213);
    line(ink, 6, -24, -219, -24, -259, 24, -259, 24, -219);
    poly(ink, -43, -253, 0, -286, 43, -253);
    line(ink, 5, 0, -282, 0, -300);
    disc(0, -236, 13, foam);
    poly(foam + "85", -7, -239, -720, -345, -720, -150, -7, -229);
    for (let i = 0; i < 3; i++)
      line(ink, 7, -4, -181 + i * 64, -4, -162 + i * 64);
    c.restore();
  }
  if (n % 3 === 0) tower(n === 0 ? 684 : 418, 350, n === 0 ? 1 : 0.73);
  if (n % 3 === 1) {
    for (let i = 0; i < 3; i++) {
      const l = 300 + i * 143,
        y = 180 + i * 48;
      poly(ink, l - 70, 360, l - 55, y, l + 20, y, l + 41, 360);
      poly(ink, l - 80, y, l - 15, y - 100, l + 49, y);
      for (let j = 0; j < 4; j++)
        line(sun, 9, l - 35 + j * 15, y + 22, l - 35 + j * 15, y + 51);
    }
  }
  if (n % 3 === 2) {
    c.save();
    c.translate(n === 2 ? 650 : 350, 260);
    disc(0, 0, 209, ink);
    disc(0, 0, 190, base);
    disc(0, 0, 174, ink);
    disc(0, 0, 162, foam);
    for (let i = 0; i < 60; i++) {
      c.rotate(Math.PI / 30);
      line(ink, i % 5 ? 2 : 8, 0, 150, 0, i % 5 ? 138 : 122);
    }
    line(ink, 11, 0, -99, 0, 0, 99, 56);
    line(red, 5, 0, 0, -108, 73);
    disc(0, 0, 13, ink);
    c.restore();
  }
  if (n % 3 !== 2) {
    const a = n % 2 ? 710 : 285;
    c.save();
    c.translate(a, 433);
    poly(ink, -127, -28, 131, -28, 83, 9, -89, 9);
    line(ink, 6, 0, -23, 0, -190);
    poly(foam, -10, -174, -110, -39, -10, -39);
    poly(red, 9, -151, 89, -39, 9, -39);
    c.restore();
  }
  poly(ink, 0, 410, 96, 440, 235, 521, 383, 520, 554, 540, 0, 540);
  poly(ink, 960, 409, 798, 507, 552, 540, 960, 540);
  const img = c.getImageData(0, 0, 960, 540);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = (rand() - 0.5) * 25;
    img.data[i] += v;
    img.data[i + 1] += v;
    img.data[i + 2] += v;
  }
  c.putImageData(img, 0, 0);
  return canvas;
}
export async function example() {
  const art = await Promise.all(
    Array.from({ length: 6 }, async (_, i) =>
      upload(
        await new Promise<Blob>((r) =>
          printScene(i).toBlob((b) => r(b!), "image/jpeg", 0.87),
        ),
      ),
    ),
  );
  const { world } = await api<{ world: string }>("create_world", {
    title: "Bellwater",
  });
  const { edition, head, manuscript } = await api<{
    edition: string;
    head: number;
    manuscript: string;
  }>("start_manuscript", {
    title: "The Last Light",
    world,
  });
  const reference = async (p: Page) => {
    p.scopes = [
      p.kind === "Character" ? "product=" + manuscript : "world=" + world,
    ];
    await api("write_reference", { page: p });
    return p.id;
  };
  const sound = await reference({
    ...page("Place", "Bellwater Sound"),
    cover: art[1],
    synopsis: "A drowned town on the last ferry route.",
    parts: [
      block(
        "paragraph",
        "At low water the street signs break the surface. The pilots still give directions by the old shops. At high water there’s only the bell tower, and sometimes even that disappears.",
      ),
    ],
  });
  const tower = await reference({
    ...page("Place", "Keeper’s Light"),
    cover: art[0],
    links: [{ verb: "located in", target: sound }],
    parts: [
      block(
        "paragraph",
        "The keeper’s family lived below the lamp in three round rooms. The stairs still smell of boiled linen.",
      ),
    ],
  });
  const code = await reference({
    ...page("Lore", "The linen signal"),
    links: [{ verb: "about", target: tower }],
    parts: [
      block(
        "paragraph",
        "Three long flashes followed by two short ones once brought the laundry boat. Only the keeper’s children still know the code.",
      ),
    ],
  });
  const eda = await reference({
    ...page("Character", "Eda"),
    profile: {
      aliases: "Captain Vale",
      role: "Ferry pilot",
      voice:
        "Gives orders as questions. She’ll name an exact number when she can’t bring herself to say what it means.",
    },
    synopsis: "Pilot of the last ferry out of Bellwater.",
    parts: [
      block(
        "paragraph",
        "She still takes the long way around the drowned houses, even at high water. Her first crossing was in the laundry boat, standing on a crate to see past the bow.",
      ),
    ],
    links: [{ verb: "lives in", target: sound }],
  });
  const finn = await reference({
    ...page("Character", "Finn"),
    profile: {
      role: "Clock repairer",
      voice:
        "Listens for the mistake in a sentence and hands it back as a joke.",
    },
    synopsis: "Eda’s younger brother.",
    parts: [
      block(
        "paragraph",
        "He grew up in a lighthouse and has a particular ear for clocks. He can tell which street they’re on from the bells below the hull.",
      ),
    ],
    links: [
      {
        verb: "related to",
        target: eda,
        detail:
          "Younger brother. They last worked together on the laundry run.",
      },
      { verb: "lives in", target: sound },
    ],
  });
  const line = (speaker: string, text: string, direction = "") => ({
    ...block("line", text),
    speaker,
    direction,
  });
  const pages: Page[] = [],
    order: Place[] = [];
  function add(
    kind: string,
    title: string,
    synopsis: string,
    i: number,
    parts: Page["parts"],
    parent = "",
    guard = "",
  ) {
    const p = { ...page(kind, title), synopsis, parts, cover: art[i] || "" };
    pages.push(p);
    const pl = { ...placement(p.id, parent), guard };
    order.push(pl);
    return pl.id;
  }
  const act = add("Sequence", "The flooded coast", "", -1, []);
  add(
    "Scene",
    "The keeper’s signal",
    "On the last ferry out of Bellwater, Eda spots a light in the abandoned tower.",
    0,
    [
      block("heading", "EXT. BELLWATER SOUND · EVENING"),
      block(
        "action",
        "Eda brings the ferry around so her last two passengers can see the roofs of their old street. A woman waves to the chimney of her own house.",
      ),
      line(finn, "Did you leave anybody up there?"),
      block(
        "action",
        "He points past the chimneys. Eda shields her eyes. The lighthouse is giving three long flashes, then two quick ones.",
      ),
      line(eda, "Give me the glasses, would you?"),
      line(finn, "You can see it fine. You just counted them on my arm."),
    ],
    act,
  );
  add(
    "Dialogue",
    "Above the rooftops",
    "Finn recognizes a family signal and asks his sister to turn the ferry around.",
    1,
    [
      line(
        eda,
        "The lamp turns on its own. Dad fixed it up that way before we left.",
      ),
      line(
        finn,
        "Right. And did he teach it to ask us to bring him a clean shirt?",
      ),
      block("action", "They watch another five flashes."),
      line(eda, "I put three in his bag myself.", "quietly"),
    ],
    act,
  );
  const panels = [
    "The minute hand catches on a brass pin.",
    "The water reaches the clock face.",
    "A shaft of light crosses the wheelhouse.",
    "The ferry turns back.",
  ].map((text, i) => ({
    ...block("panel", text),
    span: [2, 4, 4, 2][i],
    height: 2,
    caption: [
      "Six minutes to high water.",
      "Five.",
      "A clean shirt, please.",
      "Eda gives the wheel to Finn.",
    ][i],
    art: art[[2, 1, 0, 3][i]],
  }));
  add(
    "Comic",
    "Six minutes",
    "As the sea climbs the old clock, the lamp flashes again. A wordless decision.",
    2,
    panels,
    act,
  );
  add(
    "Mission",
    "Back to the light",
    "Find a clear passage across the rooftops before the tide turns.",
    3,
    [
      block(
        "briefing",
        "The ferry draws too much water to cross the churchyard. There’s a channel down the old high street if you can find it.",
      ),
      block("objective", "Reach the lighthouse steps before high water."),
      block(
        "instruction",
        "Select the ferry, then choose a buoy to plot a course.",
      ),
    ],
    act,
  );
  add(
    "Choice",
    "Which channel?",
    "The narrow cut saves time. The long way keeps the ferry clear of the bell tower.",
    4,
    [
      { ...block("option", "Take the narrow cut"), cue: "channel=cut" },
      { ...block("option", "Follow the buoys"), cue: "channel=buoys" },
    ],
    act,
  );
  add(
    "Scene",
    "The bell below",
    "The sound of the submerged bell brings Eda to a stop.",
    5,
    [
      {
        ...block(
          "action",
          "The keel brushes the weathervane. Under their feet the whole hull starts to sing.",
        ),
        guard: "channel=cut",
      },
      {
        ...block(
          "action",
          "The bell rings under the last buoy. Eda cuts the motor.",
        ),
        guard: "channel=buoys",
      },
      line(finn, "How long can somebody stay in the air pocket under a roof?"),
    ],
    act,
  );
  pages[1].links = [{ verb: "set in", target: sound }];
  pages[1].parts[3].refs = [tower];
  pages[2].parts[1].refs = [code];
  const event = {
    ...page("Event", "The keeper signals from the tower"),
    synopsis: "The tower is occupied after the last evacuation.",
    parts: [
      {
        ...block("beat", "The keeper sends the family signal."),
        cue: "Before the last crossing",
        refs: [code, tower],
      },
    ],
  };
  const thread = {
    ...page("Thread", "Reading the flashes"),
    parts: [
      {
        ...block("beat", "Eda sees the signal but dismisses it."),
        destination: order[1].id,
        passages: [pages[1].parts[3].id],
        event: event.id,
      },
      {
        ...block("beat", "Finn recognizes their father's request."),
        destination: order[2].id,
        passages: [pages[2].parts[1].id],
        event: event.id,
      },
      {
        ...block("beat", "Eda turns the ferry back."),
        destination: order[3].id,
        passages: [pages[3].parts[3].id],
      },
    ],
  };
  const slot = (n: number, ...ids: number[]) => ({
    ...block("slot"),
    destination: order[n].id,
    passages: ids.map((i) => pages[n].parts[i].id),
  });
  const play = {
    ...page("Experience", "The crossing · player view"),
    parts: [
      block("screen", "The last ferry"),
      slot(1),
      block("screen", "The signal"),
      slot(2),
      slot(3),
      block("screen", "At the wheel"),
      slot(4),
      slot(5),
      block("screen", "Under the bell"),
      slot(6),
    ],
  };
  pages.push(thread, event, play);
  await api("arrange_storyboard", {
    edition,
    expected: head,
    pages,
    order,
    summary: "The flooded coast",
  });
  return edition;
}
