/**
 * ทดสอบว่า schema กับสูตรดาเมจทำงานถูก โดยไม่ต้องมีข้อมูลจริงในโปรเจกต์
 *
 * มีไว้เพราะ data/ ยังว่างอยู่ — ถ้าไม่มีไฟล์นี้ validate:data จะผ่านตลอด
 * แม้ schema จะพังอยู่ ทำให้ไม่รู้ตัวจนวันที่เริ่มกรอกข้อมูลจริง
 */
import { buildLoadout, character, food, linkChain, monsterling, skill } from "../src/lib/schema/entities";
import { computeDamage, proficiencyToPercent, sumBuffs } from "../src/lib/formula";
import { awakenGroups, canRecastSpecial, receivedEffects, statSheet, teamDamage, unusableReason } from "../src/lib/team-damage";
import { LINK_CHAINS, characterById } from "../src/lib/data";
import { tierList, rankedCharacters } from "../src/lib/tier-list";
import { chainAppears, chainEffects } from "../src/lib/link-chain-effects";
import { LINK_CHAIN_LIST_IS_COMPLETE, linkableBadge, linkableIds, linkableOf } from "../src/lib/linkable";
import type { Effect } from "../src/lib/schema/common";

let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) { console.log(`  ✓ ${name}`); return; }
  failed += 1;
  console.error(`  ✗ ${name}${detail ? " — " + detail : ""}`);
}

const src = { verifiedAt: "2026-09-11", gameVersion: "1.4.0" };
const t = (th: string) => ({ th });

function sampleCharacter(patch: Record<string, unknown> = {}) {
  const skill = { name: t("สกิล"), desc: t("คำอธิบาย"), effects: [] };
  return {
    id: "test-char",
    name: t("ทดสอบ"),
    rarity: 4, element: "fire", role: "assassin", tags: ["burst"],
    stats: { atLevel: 80, hp: 12000, atk: 1300, def: 600, critRate: 5, critDmg: 50 },
    skills: { basic: skill, switch: skill, special: skill, ultimate: skill },
    awaken: [{ stage: 3, desc: t("+2 เลเวลสกิล"), skillLevelBonus: 2 }],
    provides: [], needs: ["critDmgBuff"],
    source: src,
    ...patch,
  };
}

console.log("\nschema");
check("ตัวละครที่ถูกต้องผ่าน", character.safeParse(sampleCharacter()).success);
check("id พิมพ์ใหญ่ถูกปฏิเสธ", !character.safeParse(sampleCharacter({ id: "Test_Char" })).success);
check("ธาตุนอกพจนานุกรมถูกปฏิเสธ", !character.safeParse(sampleCharacter({ element: "plasma" })).success);
check("แท็กนอกพจนานุกรมถูกปฏิเสธ", !character.safeParse(sampleCharacter({ tags: ["superBurst"] })).success);
check("verifiedAt ผิดรูปแบบถูกปฏิเสธ",
  !character.safeParse(sampleCharacter({ source: { ...src, verifiedAt: "11/09/2026" } })).success);
check("ข้อความที่ไม่มีทั้ง th และ en ถูกปฏิเสธ", !character.safeParse(sampleCharacter({ name: {} })).success);

const scaling = (n: number) => Array.from({ length: n }, () => 100);
const withBasicValues = (values: unknown) => sampleCharacter({
  skills: {
    ...(sampleCharacter().skills as Record<string, unknown>),
    basic: { name: t("a"), desc: t("b"), effects: [], values },
  },
});
check("scaling ต้องมี 16 ช่อง", !character.safeParse(
  withBasicValues([{ label: t("ขั้น 1"), unit: "percent", scaling: scaling(12) }])).success);
check("scaling 16 ช่องที่มี null ผ่าน", character.safeParse(
  withBasicValues([{ label: t("ขั้น 1"), unit: "percent",
    scaling: [...scaling(12), null, null, null, null] }])).success);
// จอสกิลเดียวมีได้หลายบรรทัด และหน่วยคนละแบบกันในสกิลเดียว
check("สกิลเดียวเก็บได้หลายบรรทัดและคนละหน่วย", character.safeParse(
  withBasicValues([
    { label: t("ขั้น 1"), unit: "percent", scaling: [...scaling(1), ...Array(15).fill(null)] },
    { label: t("นานขึ้น"), unit: "seconds", scaling: [...scaling(1), ...Array(15).fill(null)] },
  ])).success);

console.log("\nเอฟเฟกต์");
const foodBase = { id: "f", name: t("อาหาร"), category: "entree", durationSec: 1800, source: src };
check("มี value แต่ไม่มี unit ถูกปฏิเสธ", !food.safeParse({
  ...foodBase, effects: [{ kind: "buff", stat: "atk", value: 18, target: "team", trigger: "always" }],
}).success);
check("buff ที่ไม่มี stat ถูกปฏิเสธ", !food.safeParse({
  ...foodBase, effects: [{ kind: "buff", value: 18, unit: "percent", target: "team", trigger: "always" }],
}).success);
check("hpBelow ที่ไม่มีเงื่อนไขถูกปฏิเสธ", !food.safeParse({
  ...foodBase, effects: [{ kind: "buff", stat: "atk", value: 18, unit: "percent", target: "team", trigger: "hpBelow" }],
}).success);
check("เอฟเฟกต์ที่ครบถ้วนผ่าน", food.safeParse({
  ...foodBase, effects: [{ kind: "buff", stat: "atk", value: 18, unit: "percent", target: "team", trigger: "always" }],
}).success);

console.log("\nสูตรดาเมจ");
const buffs: Effect[] = [
  { kind: "buff", stat: "atk", value: 12, unit: "percent", target: "self", trigger: "passive" },
  { kind: "buff", stat: "atk", value: 18, unit: "percent", target: "team", trigger: "always" },
  { kind: "buff", stat: "atk", value: 50, unit: "flat", target: "self", trigger: "passive" },
  { kind: "buff", stat: "def", value: 15, unit: "percent", target: "self", trigger: "passive" },
];
const summed = sumBuffs(buffs, "atk");
check("รวมบัฟ % เฉพาะ stat ที่ขอ", summed.percent === 30, `ได้ ${summed.percent} ควรเป็น 30`);
check("รวมบัฟค่าคงที่แยกจาก %", summed.flat === 50, `ได้ ${summed.flat} ควรเป็น 50`);

// ตัวอย่างในชีตชุมชน V1.13 — เวอร์น่า Lv.60 ตี Custos-15 ชีตได้ 329,147
const sheet = computeDamage({
  atkBase: 1855, atkFlat: 5066, atkPercent: 52, skillPercent: 100,
  critRate: 100, critDmg: 190, elementalDmg: 187.5, weaknessHit: true,
  bossDmg: 38, basicAttackDmg: 70, brawlDmg: 43.5389, enemiesOnField: 1, alliesOnField: 1,
  enemyDef: 2212, defReduction: 25, enemyEleDef: 0, enemyRes: 0, resShred: 51.55,
});
check("สูตรชีตชุมชน: ตัวอย่างในชีตได้ 329,147", Math.trunc(sheet.onCrit) === 329147, `ได้ ${sheet.onCrit}`);
check("คริ 100% = ค่าเฉลี่ยเท่าดาเมจคริ", Math.abs(sheet.average - sheet.onCrit) < 1e-6);
check("ช่วงดาเมจ ±30%", Math.abs(sheet.range[0] - sheet.average * 0.7) < 1e-6 && Math.abs(sheet.range[1] - sheet.average * 1.3) < 1e-6);

const noDef = computeDamage({ atkBase: 1300, buffs, skillPercent: 500, critRate: 5, critDmg: 50 });
check("ATK รวมใช้บัฟ % และค่าคงที่", Math.abs(noDef.atkTotal - (1300 + 50) * 1.3) < 1e-9, `ได้ ${noDef.atkTotal}`);
check("ไม่ใส่ป้องกันศัตรู = ข้ามขั้นนั้นแล้วเตือน",
  noDef.steps.find((s) => s.id === "defenseFactor")?.skipped === true &&
  noDef.caveats.some((c) => c.includes("ก่อนหักป้องกัน")));
check("ความชำนาญ 1,078 = 12.18% ตรงกับจอเกม", Math.abs(proficiencyToPercent(1078) - 12.18) < 0.01);

// ---------- ดาเมจรวมทั้งทีม ----------
console.log("\nดาเมจรวมทั้งทีม");
{
  const solo = teamDamage({ awaken: 0, food: {}, members: [{ characterId: "gabi", equipment: {}, substats: {}, monsterlings: [] }] });
  const basic = solo.members[0].skills.find((s) => s.skill === "basic");
  const labels = (basic?.rows ?? []).map((r) => r.label.en);
  check("นับโจมตีพื้นฐานครบชุด", labels.includes("1st Hit DMG") && labels.includes("4th Hit DMG"), labels.join(", "));
  check("ไม่นับท่าโต้กลับและแถวบัฟ", !labels.some((l) => /Counter|Boost|Duration/.test(l ?? "")), labels.join(", "));
  check("รวมทั้งทีม = ผลรวมของสมาชิก", Math.abs(solo.total - solo.members[0].total) < 1e-6);
  const withFood = teamDamage({
    awaken: 0,
    food: { entree: "green-cappy-forest-stew" },
    members: [{ characterId: "gabi", equipment: {}, substats: {}, monsterlings: [] }],
  });
  check("อาหารเพิ่ม ATK แล้วดาเมจขึ้น", withFood.total > solo.total);
  const withGloves = teamDamage({
    awaken: 0,
    food: {},
    members: [{ characterId: "gabi", equipment: { gloves: "avengers-gauntlet" }, substats: {}, monsterlings: [] }],
  });
  check("ค่าหลักถุงมือ (ATK) ถูกนับ", withGloves.total > solo.total);
  const withBoots = teamDamage({
    awaken: 0,
    food: {},
    members: [{ characterId: "gabi", equipment: { footwear: "breeze-walkers" }, substats: {}, monsterlings: [] }],
  });
  check("ความชำนาญจากรองเท้าเพิ่มดาเมจปะทะของบรอว์เลอร์", withBoots.total > solo.total);
  const withSubs = teamDamage({
    awaken: 0, food: {},
    members: [{ characterId: "gabi", equipment: { gloves: "avengers-gauntlet" }, substats: { gloves: ["critDmg", "atk"] }, monsterlings: [] }],
  });
  check("ค่ารองต่ำสุดถูกนับ (ดาเมจคริ + ATK)", withSubs.total > withGloves.total);
  // รองเท้า 2,775 แทนค่าพื้นฐาน 1,078 ไม่ได้บวก — ดาเมจปะทะเข้าสูตรเป็น 1 + 0.045 × (1 + ปะทะ%)
  const ratio = (1 + 0.045 * (1 + 2775 * 0.000113)) / (1 + 0.045 * (1 + 0.1218));
  check("ความชำนาญรองเท้าแทนค่าพื้นฐาน ไม่ได้บวก", Math.abs(withBoots.total / solo.total - ratio) < 1e-6,
    `ได้ ${withBoots.total / solo.total} ควรเป็น ${ratio}`);

  // คมเยือกแข็งฯ +80% ต้องใช้สกิลพิเศษซ้ำภายใน 5.8 วิ — กาบิคูลดาวน์ 11.5 ไม่ทัน, Ophelia กด E ต่อได้ (ทดสอบในเกม 2026-10-29)
  const has80 = (id: string) =>
    receivedEffects({ awaken: 0, food: {}, members: [{ characterId: id, artifacts: ["subzero-verdict"], equipment: {}, substats: {}, monsterlings: [] }] })[0]
      .effects.some((x) => x.effect.condition?.specialRecastWithinSec !== undefined);
  check("กาบิ (คูลดาวน์ 11.5 วิ) ไม่ได้ +80% ของคมเยือกแข็งฯ", !has80("gabi"));
  check("Ophelia (สกิลพิเศษกดต่อได้) ได้ +80% ของคมเยือกแข็งฯ", has80("ophelia"));
  const flameFx = (id: string) =>
    receivedEffects({ awaken: 0, food: {}, members: [{ characterId: id, artifacts: ["the-flame-that-dreams-of-justice"], equipment: {}, substats: {}, monsterlings: [] }] })[0]
      .effects.some((x) => x.effect.condition?.requiresAttackElementChange);
  check("ตัวที่ไม่มีสกิลเปลี่ยนธาตุโจมตี ไม่ได้เอฟเฟกต์ที่ต้องเปลี่ยนธาตุ", !flameFx("gabi"));
  const weakMem = (traits: string[]) => ({ characterId: "gabi", equipment: {}, substats: {},
    monsterlings: [{ id: "rock-fist-dude", traits: traits.map((id) => ({ id, grade: "gold" as const })) }] });
  const plain = { awaken: 0, food: {}, members: [weakMem([])] };
  const withWeakTrait = { awaken: 0, food: {}, members: [weakMem(["weakness-dmg"])] };
  check("Trait ซ้ำในมอนตัวเดียวกัน = ไม่ผ่าน", !buildLoadout.safeParse({ awaken: 0, food: {},
    members: [weakMem(["atk", "atk"])] }).success);
  {
    const sp = (traits: string[]) => teamDamage({ awaken: 0, food: {}, members: [weakMem(traits)] })
      .members[0].skills.find((x) => x.skill === "special")!.average;
    check("ลดคูลดาวน์สกิลพิเศษทอง 15% = ดาเมจสกิลพิเศษ × 1/0.85",
      Math.abs(sp(["special-skill-cooldown"]) / sp([]) - 1 / 0.85) < 1e-9, `ได้ ${sp(["special-skill-cooldown"]) / sp([])}`);
  }
  {
    const eldo = (weaknessHit: boolean) => receivedEffects({ awaken: 0, food: {}, weaknessHit,
      members: [{ characterId: "gabi", equipment: {}, substats: {}, monsterlings: [{ id: "el-dorado-guardian", traits: [] }] }] })[0]
      .effects.some((x) => x.effect.trigger === "onWeaknessHit");
    check("บัฟเมื่อตีจุดอ่อน (ผู้พิทักษ์แห่งนครทองคำ) นับเฉพาะบิ้วที่ตีจุดอ่อน", eldo(true) && !eldo(false));
  }
  {
    const gabi = characterById("gabi")!;
    const windShred = { kind: "debuff", stat: "res", damageType: "wind", value: 6, unit: "percent", target: "enemy", trigger: "onSpecialSkillHit" } as Effect;
    check("ลดต้านทานลมในทีมที่ไม่มีตัวธาตุลม = ทีมใช้ไม่ได้", unusableReason(gabi, windShred, 0, [gabi]) === "teamElement");
    check("ลดต้านทานลมในทีมที่มีตัวธาตุลม = ใช้ได้", unusableReason(gabi, windShred, 0, [gabi, characterById("chloe")!]) === undefined);
  }
  {
    const gem = LINK_CHAINS.find((c) => c.id === "golems-gem")!;
    const fx = chainEffects(gem).effects;
    check("ลิงก์เชน: แปลง \"ลดต้านทานธาตุดิน 10%\" เป็นดีบัฟศัตรู",
      fx.some((e) => e.stat === "res" && e.damageType === "earth" && e.value === 10 && e.target === "enemy"));
    const claw = LINK_CHAINS.find((c) => c.id === "poisoned-claw")!;
    const fsd = characterById("francis-summer-dive")!;
    check("ลิงก์เชนที่โผล่ตอนหลบโต้กลับ ไม่โผล่ในรอบ สับเปลี่ยน/พิเศษ/อัลติเมต", !chainAppears(claw, fsd, ["switch", "special", "ultimate"], true));
    check("ลิงก์เชนที่โผล่ตอนใช้สกิลพิเศษ โผล่ในรอบที่มีสกิลพิเศษ", chainAppears(gem, fsd, ["switch", "special", "ultimate"], true));
    const msc = LINK_CHAINS.find((c) => c.id === "mutated-spirit-core")!;
    const bris = characterById("brisshell")!;
    check("ลิงก์เชนที่โผล่ตอนตีศัตรูมึนงง นับเฉพาะบิ้วที่ทีมทำมึนงงไว",
      chainAppears(msc, bris, ["switch", "special", "ultimate"], true, true) && !chainAppears(msc, bris, ["switch", "special", "ultimate"], true));
    const mem = { characterId: "gabi", equipment: {}, substats: {}, linkChain: "frangible-pebble",
      monsterlings: [{ id: "rock-fist-dude", traits: [] }] };
    const withChain = teamDamage({ awaken: 0, food: {}, members: [mem] }).members[0];
    check("ดาเมจลิงก์เชนถูกนับเข้าดาเมจรวม", withChain.chain >= 0 && Math.abs(withChain.total - withChain.skills.reduce((n, x) => n + x.average, 0) - withChain.chain) < 1e-6);
  }
  check("บัฟที่ต้องหลบหลีกโต้กลับไม่ถูกนับ (เกิดนาน ๆ ที)",
    !receivedEffects({ awaken: 0, food: {}, members: [{ characterId: "gabi", equipment: {}, substats: {},
      monsterlings: [{ id: "amons-shadow", traits: [] }] }] })[0].effects.some((x) => x.effect.trigger === "onEvasionCounter"));
  {
    const sir = { headgear: "ascendant-white-wolfs-mask", chestpiece: "ascendant-white-wolfs-restraints" };
    const one = receivedEffects({ awaken: 0, food: {}, members: [
      { characterId: "gabi", equipment: sir, substats: {}, monsterlings: [] },
      { characterId: "francis-summer-dive", equipment: sir, substats: {}, monsterlings: [] },
    ] })[0].effects.filter((x) => x.effect.target === "team" && x.effect.damageType === "earth" && x.effect.value === 7.5);
    check("บัฟทีมจากเซ็ตเดียวกันสองคน นับครั้งเดียว", one.length === 1, `ได้ ${one.length}`);
  }
  check("ตีจุดอ่อนแรงกว่าไม่ตี", teamDamage(plain, { weakness: true }).total > teamDamage(plain).total);
  check("Trait ดาเมจจุดอ่อนไม่มีผลถ้าไม่ตีจุดอ่อน",
    Math.abs(teamDamage(withWeakTrait).total - teamDamage(plain).total) < 1e-6);
  check("Trait ดาเมจจุดอ่อนเพิ่มดาเมจเมื่อตีจุดอ่อน",
    teamDamage(withWeakTrait, { weakness: true }).total > teamDamage(plain, { weakness: true }).total);
  check("ลดคูลดาวน์ 60% แล้วกาบิ (11.5 → 4.6 วิ) ใช้ซ้ำทันใน 5.8 วิ", canRecastSpecial(characterById("gabi")!, 5.8, 60) === true);
  check("คูลดาวน์ 8 วิ ใช้ซ้ำภายใน 5.8 วิไม่ได้", canRecastSpecial(characterById("chloe")!, 5.8) === false);
}

// ---------- ชนิดดาเมจอยู่ที่ท่า ไม่ใช่ที่ตัวละคร ----------
const skillShape = { name: t("ท่า"), desc: t("คำอธิบาย") };
check("สกิลเก็บชนิดดาเมจของตัวเองได้ และคนละอันกับธาตุตัวละคร",
  skill.safeParse({ ...skillShape, damageType: "physical" }).success);
check("สกิลที่เปลี่ยนธาตุการตีปกติ เก็บได้",
  skill.safeParse({ ...skillShape, damageType: "fire", changesBasicAttackTo: "fire" }).success);
check("สกิลที่ไม่สร้างดาเมจ ไม่ต้องมี damageType",
  skill.safeParse(skillShape).success);

// ---------- ตัวละครเก็บแบบยังอ่านไม่ครบได้ ----------
// จอแรกของตัวละครให้แค่ชื่อ ธาตุ บทบาท ดาว — สกิลกับค่าพลังเปล่ามาทีหลัง
check("ตัวละครที่ยังไม่มีสกิลและค่าพลัง ผ่าน schema ได้",
  character.safeParse({ id: "vivian", name: t("วิเวียน"), rarity: 4,
    element: "fire", role: "supporter", range: "melee", awaken: [], source: src }).success);
check("ความหายากของตัวละครเป็นจำนวนดาว ไม่ใช่ SSR",
  !character.safeParse({ id: "vivian", name: t("วิเวียน"), rarity: "SSR",
    element: "fire", role: "supporter", awaken: [], source: src }).success);
// เกมมีแค่ 4 ดาวกับ 5 ดาว เลข 3 คืออ่านจอผิด ไม่ใช่ตัวละครหายาก
check("ตัวละคร 3 ดาวไม่มีในเกม = ไม่ผ่าน",
  !character.safeParse({ id: "vivian", name: t("วิเวียน"), rarity: 3,
    element: "fire", role: "supporter", awaken: [], source: src }).success);
check("ตัวละคร 5 ดาวผ่าน",
  character.safeParse({ id: "vivian", name: t("วิเวียน"), rarity: 5,
    element: "fire", role: "supporter", awaken: [], source: src }).success);
check("ดาเมจคริติคอลฐาน 50 ผ่านได้ (เก็บเป็นส่วนที่บวกเพิ่ม ไม่ใช่ตัวคูณ 150)",
  character.safeParse({ id: "vivian", name: t("วิเวียน"), rarity: 4,
    element: "fire", role: "supporter", awaken: [], source: src,
    stats: { atLevel: 60, hp: 10243, atk: 1943, def: 638,
      critRate: 5, critDmg: 50 } }).success);

// ---------- เอฟเฟกต์สายพันธุ์ของมอนสเตอร์ลิง ----------
const speciesEffect = {
  kind: "buff", stat: "atk", value: 5.78, unit: "percent",
  target: "team", trigger: "onWeaknessHit", durationSec: 10,
  internalCooldownSec: 20, condition: { vsBoss: true },
};
// "ดาเมจคริติคอลของสกิลอัลติเมต" = critDmg + scopes ["ultimate"] ไม่ใช่ stat ใหม่
const scoped = {
  kind: "buff", stat: "critDmg", scopes: ["ultimate"], value: 6.25, unit: "percent",
  target: "self", trigger: "always",
};
check("ขอบเขต (scopes) แยกจาก stat ได้",
  monsterling.safeParse({ id: "bop-kkaebi", name: t("แกบีฟ้า"),
    speciesEffects: [scoped], effectsRank: "gold", source: src }).success);
check("scopes ที่ไม่มีในคำศัพท์ = ไม่ผ่าน",
  !monsterling.safeParse({ id: "bop-kkaebi", name: t("แกบีฟ้า"),
    speciesEffects: [{ ...scoped, scopes: ["ultimateSkill"] }],
    effectsRank: "gold", source: src }).success);
// "ท่าที่ไปกระตุ้น" คนละอันกับ "ท่าที่ผลไปลง" — ออนแซคริด้วยอัลติเมต แต่ได้ดาเมจคริทุกท่า
check("triggerScope จำกัดท่าที่กระตุ้น ไม่ใช่ขอบเขตของผล",
  monsterling.safeParse({ id: "onsae", name: t("ออนแซ"),
    speciesEffects: [{ kind: "buff", stat: "critDmg", value: 11, unit: "percent",
      target: "self", trigger: "onCrit", durationSec: 5,
      condition: { triggerScope: "ultimate" } }],
    effectsRank: "gold", source: src }).success);
check("triggerScope นอกพจนานุกรม = ไม่ผ่าน",
  !monsterling.safeParse({ id: "onsae", name: t("ออนแซ"),
    speciesEffects: [{ kind: "buff", stat: "critDmg", value: 11, unit: "percent",
      target: "self", trigger: "onCrit",
      condition: { triggerScope: "ultimateSkill" } }],
    effectsRank: "gold", source: src }).success);
// เกมซ้อนขอบเขตได้ เช่น "Ultimate Skill Elemental Weakness DMG" ของอูรกัช
check("scopes ซ้อนกันสองชั้นได้",
  monsterling.safeParse({ id: "urgash", name: t("อูรกัช"),
    speciesEffects: [{ ...scoped, stat: "dmgDealt", scopes: ["ultimate", "weaknessHit"] }],
    effectsRank: "gold", source: src }).success);
check("scopes ว่าง = ไม่ผ่าน ต้องไม่ใส่ฟิลด์ไปเลยถ้าไม่มีขอบเขต",
  !monsterling.safeParse({ id: "urgash", name: t("อูรกัช"),
    speciesEffects: [{ ...scoped, scopes: [] }],
    effectsRank: "gold", source: src }).success);
// "ฟื้นฟู 2.4% ของพลังชีวิตสูงสุด" ต่างจาก "เพิ่มพลังชีวิตสูงสุด 2.4%" — ตัวแยกคือ kind
check("เอฟเฟกต์ฟื้นฟูเก็บเป็น kind heal ได้",
  monsterling.safeParse({ id: "cappy-mama", name: t("ช้อปปี้มัม"),
    speciesEffects: [{ kind: "heal", stat: "hp", value: 2.4, unit: "percent",
      target: "self", trigger: "onSpecialSkillHit", internalCooldownSec: 15 }],
    effectsRank: "gold", source: src }).success);
check("damageType รับ physical ได้ ต่างจาก element ที่มีแค่ 5 ธาตุ",
  monsterling.safeParse({ id: "wolf", name: t("หมาป่า"),
    speciesEffects: [{ ...scoped, scopes: undefined, damageType: "physical" }],
    effectsRank: "gold", source: src }).success);
check("เอฟเฟกต์สายพันธุ์แบบมีคูลดาวน์ในตัวและจำกัดเฉพาะบอส ผ่าน schema",
  monsterling.safeParse({
    id: "el-dorado-guardian", name: t("ผู้พิทักษ์แห่งนครทองคำ"),
    speciesEffects: [speciesEffect], effectsRank: "gold", source: src,
  }).success);
check("มีเอฟเฟกต์สายพันธุ์แต่ไม่บอกแรงของมอนที่อ่านมา = ไม่ผ่าน",
  !monsterling.safeParse({
    id: "el-dorado-guardian", name: t("ผู้พิทักษ์แห่งนครทองคำ"),
    speciesEffects: [speciesEffect], source: src,
  }).success,
  "ตัวเลขขึ้นกับแรง ถ้าไม่รู้แรงก็ไม่รู้ว่าเป็นค่าเพดานหรือค่าของตัวอ่อน ๆ");
check("มอนที่ยังไม่มีเอฟเฟกต์สายพันธุ์ ไม่ต้องบอกแรง",
  monsterling.safeParse({ id: "cappy", name: t("ช้อปปี้"), source: src }).success);

// ---------- บันทึกว่าอ่านจากจอภาษาอะไร ----------
const readIn = (v: unknown) => monsterling.safeParse({
  id: "cappy", name: t("ช้อปปี้"), speciesEffects: [], source: { ...src, readIn: v },
}).success;
check("readIn รับสองภาษาได้", readIn(["th", "en"]));
check("readIn รับภาษาเดียวได้", readIn(["en"]));
check("readIn ว่าง = ไม่ผ่าน ไม่ใส่ฟิลด์ไปเลยถ้ายังไม่รู้", !readIn([]));
check("readIn ที่ไม่ใช่ภาษาของเว็บ = ไม่ผ่าน", !readIn(["kr"]));

// ---------- ลิงก์เชนไม่เก็บข้อความบรรยายท่า ----------
// ถ้าใครใส่ desc กลับมา schema ต้องทิ้งทันที ไม่ปล่อยให้ไหลไปโผล่บนหน้าเว็บ
const chainWithDesc = linkChain.safeParse({
  id: "commanding-flute", name: t("ขลุ่ยแห่งการบัญชา"), kind: "monsterling",
  monsterlingId: "big-bro-goblin", rarity: 4,
  levels: [{
    level: 2, desc: t("ข้อความบรรยายท่า"), damageType: "physical",
    appearanceConditions: ["switchSkill"],
    appearanceInfo: { dmgPercentOfAtk: 60, cooldownSec: 15 },
  }],
  source: src,
});
check("ลิงก์เชนที่มี desc ยังผ่าน schema ได้ แต่ desc ต้องหายไป",
  chainWithDesc.success && !("desc" in chainWithDesc.data.levels[0]));

// ---------- ป้าย "ใส่ลิงก์เชนได้" ----------
const chainIds = linkableIds([
  { monsterlingId: "spadupa" },
  { monsterlingId: "greenpadupa" },
  { monsterlingId: "spadupa" },
]);
check("มอนที่มีลิงก์เชนชี้มา = yes", linkableOf("spadupa", chainIds) === "yes");
check("ลิงก์เชนสองใบชี้มอนเดียวกันไม่นับซ้ำ", chainIds.size === 2, `ได้ ${chainIds.size} ควรเป็น 2`);
check("มอนที่ไม่มีลิงก์เชนชี้มา ตอบตามธงว่ารายการในเกมครบหรือยัง",
  linkableOf("cappy", chainIds) === (LINK_CHAIN_LIST_IS_COMPLETE ? "no" : "unknown"),
  "ถ้ายังไม่ยืนยันว่ารายการลิงก์เชนในเกมครบ ห้ามสรุปว่าใส่ไม่ได้");
check("unknown ไม่แปะป้าย", linkableBadge("unknown") === null);
check("yes แปะป้ายสองภาษา", linkableBadge("yes")?.th === "ใส่ลิงก์เชนได้");

// ---------- ปลุกพลังแยกรายตัว ----------
{
  const gabi = characterById("gabi")!;
  // ตัวละครสมมติ: มีตัวเลขแค่ขั้น 3 กับ 5 ที่เหลือเป็นข้อความ
  const textOnly = { ...gabi, awaken: gabi.awaken.map((a) => (a.stage === 3 || a.stage === 5 ? a : { ...a, effects: [], skillLevelBonus: undefined })) };
  const g = awakenGroups(textOnly);
  check("ขั้นปลุกพลังที่มีแค่ข้อความรวมกับขั้นก่อนหน้า (0–2 / 3–4 / 5–6)",
    JSON.stringify(g) === "[[0,2],[3,4],[5,6]]", JSON.stringify(g));
  check("ขั้นที่บิ้วจัดของชุดใหม่แยกเป็นตัวเลือกของตัวเอง",
    JSON.stringify(awakenGroups(textOnly, [1])) === "[[0,0],[1,2],[3,4],[5,6]]");
  const lo = buildLoadout.parse({
    awaken: 0,
    members: [{ characterId: "gabi" }, { characterId: "brisshell" }],
  });
  const atMember = (stage: number) => receivedEffects({ ...lo, members: lo.members.map((m, i) => (i === 0 ? { ...m, awaken: stage } : m)) });
  const count = (r: ReturnType<typeof receivedEffects>, i: number) => r[i].effects.filter((t) => t.from.en?.includes("Awaken") || t.from.th?.includes("ปลุกพลัง")).length;
  const a0 = receivedEffects(lo), a3 = atMember(3);
  check("ปลุกพลังของตัวหนึ่งไม่ลามไปตัวอื่นในทีม", count(a3, 1) === count(a0, 1), `${count(a3, 1)} vs ${count(a0, 1)}`);
  check("ตัวที่ปลุกพลังขั้นสูงขึ้นได้เอฟเฟกต์ปลุกพลังเพิ่ม", a3[0].effects.length > a0[0].effects.length);

  // condition.skillRow: กาบี้ปลุกพลัง 4 เพิ่มดาเมจหนึ่งพิฆาต 104% — แถวอื่นของโจมตีพื้นฐานไม่ได้
  const solo = (stage: number) => teamDamage(buildLoadout.parse({ awaken: 0, members: [{ characterId: "gabi", awaken: stage }] }));
  const rowAvg = (stage: number, label: string) => {
    const basic = solo(stage).members[0].skills.find((x) => x.skill === "basic");
    return basic?.rows.findIndex((r) => r.label.en === label) ?? -1;
  };
  check("แถวหนึ่งพิฆาตนับในรอบของกาบี้", rowAvg(0, "Crushing Blow DMG") >= 0);
  const b3 = solo(3).members[0].skills.find((x) => x.skill === "basic")!.average;
  const b4 = solo(4).members[0].skills.find((x) => x.skill === "basic")!.average;
  check("บัฟเฉพาะแถว (หนึ่งพิฆาต) เพิ่มดาเมจโจมตีพื้นฐานรวม", b4 > b3, `${b3} → ${b4}`);
  const sheet = (stage: number) => {
    const r = receivedEffects(buildLoadout.parse({ awaken: 0, members: [{ characterId: "gabi", awaken: stage }] }))[0];
    return statSheet(r.char!, r.effects, false).basicAttackDmg;
  };
  check("บัฟเฉพาะแถวไม่นับในตารางค่าพลังรวม", sheet(4) === sheet(3), `${sheet(3)} vs ${sheet(4)}`);
}

// ---------- จุดอ่อนธาตุนับเฉพาะธาตุของตัวหลัก ----------
{
  // ผู้เล่นบอก 2026-10-31: ตีบอสที่แพ้ธาตุดินด้วยธาตุลม ไม่ได้อะไรจากจุดอ่อน
  const lo = buildLoadout.parse({ awaken: 0, members: [{ characterId: "gabi" }, { characterId: "chloe" }] });
  const w = teamDamage(lo, { weakness: true }), n = teamDamage(lo, { weakness: false });
  const gain = (i: number) => w.members[i].total / n.members[i].total;
  check("ตัวธาตุอื่นในทีมได้จากจุดอ่อนน้อยกว่าตัวธาตุเดียวกับตัวหลัก", gain(1) < gain(0), `${gain(1)} vs ${gain(0)}`);
}

// ---------- แถวตีหลายครั้ง ----------
{
  // Ellie: Rolling Donut DMG 9.9% · Rolling Donut Max Hits 21 → นับ 9.9 × 21
  const r = teamDamage(buildLoadout.parse({ awaken: 0, members: [{ characterId: "ellie" }] }));
  const row = r.members[0].skills.find((x) => x.skill === "special")?.rows.find((x) => x.label.en === "Rolling Donut DMG");
  check("แถว X DMG คูณจำนวนครั้งจากแถว X Max Hits", Math.abs((row?.value ?? 0) - 9.9 * 21) < 1e-6, String(row?.value));
}

// ---------- ดาเมจเพิ่มเติม (bonusDmg) ----------
{
  // Nagi: Alluring Empress's Reign = ดาเมจลมเพิ่มเติม 100% → ท่าลมของ Nagi × 2 · Imperial Grace (ปลุก 2) ให้เพื่อน ไม่ใช่ตัวเอง
  const nagi = (awaken: number, team: string[] = []) =>
    teamDamage(buildLoadout.parse({ awaken, members: [{ characterId: "nagi" }, ...team.map((c) => ({ characterId: c }))] }));
  const ult = (r: ReturnType<typeof teamDamage>) => r.members[0].skills.find((x) => x.skill === "ultimate")!.average;
  check("Imperial Grace ไม่ย้อนกลับไปให้ Nagi เอง", Math.abs(ult(nagi(2)) - ult(nagi(1))) < 1e-6, `${ult(nagi(1))} vs ${ult(nagi(2))}`);
  const chloe = (aw: number) => nagi(aw, ["chloe"]).members[1].total;
  check("Imperial Grace ให้เพื่อนธาตุลมได้ดาเมจเพิ่มเติม", chloe(2) > chloe(1) * 1.5, `${chloe(1)} → ${chloe(2)}`);
  // Isabella ปลุก 4: Embrittled บนศัตรู → ท่าน้ำแข็งของเพื่อนในทีม +50%
  const isa = (aw: number) => teamDamage(buildLoadout.parse({ awaken: 0, members: [{ characterId: "ophelia" }, { characterId: "isabella", awaken: aw }] }));
  const oSwitch = (r: ReturnType<typeof teamDamage>) => r.members[0].skills.find((x) => x.skill === "switch")!.average;
  check("Embrittled ทำให้ท่าน้ำแข็งของเพื่อน +50%", Math.abs(oSwitch(isa(4)) / oSwitch(isa(3)) - 1.5) < 1e-6, String(oSwitch(isa(4)) / oSwitch(isa(3))));
}

// ---------- บัฟแปลงค่า (condition.convertFrom) ----------
{
  const solo = (id: string, awaken = 0) => receivedEffects(buildLoadout.parse({ awaken, members: [{ characterId: id }] }))[0];
  const conv = (fx: ReturnType<typeof solo>["effects"], from: string, stat: string) =>
    fx.find((t) => (t.from.en ?? "").endsWith(` · ${from}`) && t.effect.stat === stat)?.effect.value;
  // Francis: Summer Dive! แพสซีฟ: ATK = ดาเมจดินที่ได้รับ สูงสุด 25% · สกิลพิเศษให้ดาเมจดิน +40% → 25 เต็ม
  const f = solo("francis-summer-dive");
  check("แปลงดาเมจดินเป็น ATK ไม่เกิน 25%", conv(f.effects, "Preventative Care on Summer Vacation", "atk") === 25, String(conv(f.effects, "Preventative Care on Summer Vacation", "atk")));
  check("ค่าที่แปลงแล้วไม่มี convertFrom ค้าง", !f.effects.some((t) => t.effect.condition?.convertFrom));
  // Penny แพสซีฟ: Crit Rate = 30% ของดาเมจสายฟ้า สูงสุด 30% · ปลุก 6 Jackpot ให้ดาเมจสายฟ้า 24% → 7.2
  const p6 = solo("penny", 6);
  check("Penny: Crit Rate 30% ของดาเมจสายฟ้า", Math.abs((conv(p6.effects, "Electric Charge", "critRate") ?? -1) - 7.2) < 1e-6, String(conv(p6.effects, "Electric Charge", "critRate")));
  const p0 = solo("penny", 0);
  check("Penny: ไม่มีดาเมจสายฟ้า ได้ 0", conv(p0.effects, "Electric Charge", "critRate") === 0, String(conv(p0.effects, "Electric Charge", "critRate")));
  // Isabella แพสซีฟ + ปลุก 6 รวมเป็นอัตรา 83.2% เพดาน 35.2% (รวมเป็นรายการเดียว)
  const i6 = solo("isabella", 6);
  check("Isabella: แพสซีฟ + ปลุก 6 รวมเป็นรายการเดียว", i6.effects.filter((t) => t.effect.stat === "atk" && t.effect.trigger === "onApplyFreeze").length === 1);
  // Bonnie ปลุก 2: เพื่อนได้ Crit DMG 40% ของ Crit Rate ของ Bonnie (ไม่ใช่ของคนที่ได้รับ) · Bonnie เองไม่ได้
  const team = receivedEffects(buildLoadout.parse({ awaken: 0, members: [{ characterId: "chloe" }, { characterId: "bonnie", awaken: 2 }] }));
  const bonnieCr = statSheet(team[1].char!, team[1].effects, false).critRate;
  const got = conv(team[0].effects, "Encore!", "critDmg");
  check("Bonnie ปลุก 2: เพื่อนได้ Crit DMG 40% ของ Crit Rate ของ Bonnie", Math.abs((got ?? -1) - bonnieCr * 0.4) < 0.01, `${got} vs ${bonnieCr * 0.4}`);
  check("Bonnie ปลุก 2: ไม่ย้อนกลับไปให้ Bonnie", conv(team[1].effects, "Encore!", "critDmg") === undefined);
}

// ---------- แถว "X Count" ----------
{
  // Flare: Dragon Ambush 116.6% × 9 ครั้ง
  const r = teamDamage(buildLoadout.parse({ awaken: 0, members: [{ characterId: "flare" }] }));
  const row = r.members[0].skills.find((x) => x.skill === "ultimate")?.rows.find((x) => x.label.en === "Dragon Ambush DMG");
  check("แถว X Count คูณแถว X DMG", Math.abs((row?.value ?? 0) - 116.6 * 9) < 1e-6, String(row?.value));
}

// ---------- Tier list ----------
{
  const list = tierList();
  // ตัวที่ยังคิดคะแนนไม่ได้ (สกิลไม่ครบสี่ช่อง หรือสายดาเมจที่ตัวคำนวณได้ดาเมจเดี่ยว 0) ไม่เข้าอันดับ — ครบเมื่อไหร่ค่อยเข้าเอง
  const ranked = rankedCharacters();
  check("Tier list มีตัวที่คิดคะแนนได้ทุกตัว", list.length === ranked.length, `${list.length} / ${ranked.length}`);
  check("Tier list ไม่มีตัวที่สกิลไม่ครบหรือได้ดาเมจ 0", ranked.every((c) => (["basic", "switch", "special", "ultimate"] as const).every((k) => c.skills?.[k]) && (c.role === "supporter" || teamDamage(buildLoadout.parse({ awaken: 0, members: [{ characterId: c.id, awaken: 0 }] })).total > 0)));
  const covers = list.every((e) => e.ranges[0].from === 0 && e.ranges.at(-1)!.to === 6 && e.ranges.every((r, i) => i === 0 || r.from === e.ranges[i - 1].to + 1));
  check("ช่วงปลุกพลังต่อกันครบ 0–6 ทุกตัว", covers);
  const merged = list.every((e) => e.ranges.every((r, i) => i === 0 || r.tier !== e.ranges[i - 1].tier));
  check("ขั้นติดกันที่ tier เท่ากันรวมเป็นช่วงเดียว", merged);
  for (const g of ["dps", "support"] as const) check(`กลุ่ม ${g} มี tier 0`, list.some((e) => e.group === g && e.ranges.some((r) => r.tier === "0")));
}

// ---------- บัฟที่ต้องได้บัฟดาเมจธาตุก่อน (condition.requiresElementBoost) ----------
{
  // ปราณมังกรที่ลุกโชน: หินอัคนีสลัก ATK +30% ต้องได้บัฟดาเมจไฟ — Ellie (ดิน) ไม่มี · Flare มี Dragon's Breath
  const atk30 = (id: string) =>
    receivedEffects(buildLoadout.parse({ awaken: 0, members: [{ characterId: id, artifacts: ["exquisite-dragon-fire"] }] }))[0].effects.some(
      (t) => t.effect.stat === "atk" && t.effect.condition?.requiresElementBoost === "fire",
    );
  check("ไม่มีบัฟดาเมจไฟ ไม่ได้หินอัคนีสลัก (Ellie)", !atk30("ellie"));
  check("มีบัฟดาเมจไฟ ได้หินอัคนีสลัก (Flare)", atk30("flare"));
}

// ---------- เงื่อนไขของตัวที่ใส่ (requiresSelfStatus / requiresSkillInflicts) ----------
{
  const has = (id: string, art: string, stat: string) =>
    receivedEffects(buildLoadout.parse({ awaken: 0, members: [{ characterId: id, artifacts: [art] }] }))[0].effects.some(
      (t) => t.effect.stat === stat && t.from.en?.startsWith(art === "serpent-dragons-white-scale" ? "Serpent" : "Stabilized"),
    );
  // เกล็ดขาว: ตีปกติ +30% ต้องมี DMG Immunity — Nagi มี (Beguiling Scale) · Ellie ไม่มี
  check("เกล็ดขาว: Ellie ไม่มี DMG Immunity ไม่ได้ดาเมจตีปกติ +30%", !has("ellie", "serpent-dragons-white-scale", "dmgDealt"));
  check("เกล็ดขาว: Nagi ได้ดาเมจตีปกติ +30%", has("nagi", "serpent-dragons-white-scale", "dmgDealt"));
  // Stabilized Superconductor: ต้องทำ Freeze ด้วยสกิลสับเปลี่ยน — Isabella ได้ · Cloud ไม่ได้
  check("Superconductor: Isabella ได้ Crit DMG", has("isabella", "stabilized-superconductor", "critDmg"));
  check("Superconductor: Cloud สับเปลี่ยนไม่ทำ Freeze ไม่ได้ Crit DMG", !has("cloud", "stabilized-superconductor", "critDmg"));
}

// ---------- requiresStatBuff ----------
{
  // ปีศาจผู้ปรารถนา: ATK +12% ต้องได้บัฟดาเมจกดขี่ — บรีเซลมี (Attention Overload) · Yeonhwa คนเดียวไม่มี
  const atk12 = (id: string) =>
    receivedEffects(buildLoadout.parse({ awaken: 0, members: [{ characterId: id, artifacts: ["monstrous-longing"] }] }))[0].effects.some(
      (t) => t.effect.stat === "atk" && t.effect.condition?.requiresStatBuff === "suppressionDmg",
    );
  check("ปีศาจผู้ปรารถนา: บรีเซลได้ ATK +12%", atk12("brisshell"));
  check("ปีศาจผู้ปรารถนา: Yeonhwa ไม่มีบัฟดาเมจกดขี่ ไม่ได้", !atk12("yeonhwa"));
}

console.log(failed === 0 ? "\nผ่านทั้งหมด\n" : `\nไม่ผ่าน ${failed} ข้อ\n`);
if (failed > 0) process.exit(1);
