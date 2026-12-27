-- The Squire of PoE2: a companion who wears an item set of his own and uses the gems of his group. PoB counts a minion
-- only while its skill is the main one, so he is measured in a pass of his own. Everything here is nil or empty without him.
local encode = require("ew.encode")
local needs = require("ew.needs")
local squire = { }

local SKILL = "SquireCompanionPlayer"
local MINION = "Squire"
--- What stands before PoB's name of a slot he wears an item in: "Squire Weapon 1".
squire.PREFIX = "Squire "

local isPoe2 = build.itemsTab.GetWeaponSetCount ~= nil
local uses = isPoe2 and data.skills[SKILL] and data.skills[SKILL].minionUses

-- His outputs that are told, by PoB's name. A minion has some 700, most of them parts of these.
local OUTPUTS = {
	"CombinedDPS", "TotalDPS", "TotalDotDPS", "CombinedAvg", "AverageDamage", "CullingDPS", "ReservationDpsMultiplier",
	"Speed", "HitSpeed", "HitChance", "CritChance", "CritMultiplier",
	"Life", "EnergyShield", "Ward", "Toughness", "TotalEHP", "Armour", "Evasion",
	"StunThreshold", "LifeRegenRecovery", "MovementSpeedMod",
	"Str", "Dex", "Int",
	"FireResist", "ColdResist", "LightningResist", "ChaosResist",
	"PhysicalMaximumHitTaken", "FireMaximumHitTaken", "ColdMaximumHitTaken", "LightningMaximumHitTaken", "ChaosMaximumHitTaken",
}

-- The gem that summons him, with its group and the group's place.
local function summoner()
	for i, group in ipairs(uses and build.skillsTab.socketGroupList or { }) do
		for _, gem in ipairs(group.enabled and group.gemList or { }) do
			if gem.enabled and gem.gemData and gem.gemData.grantedEffect.id == SKILL then
				return gem, group, i
			end
		end
	end
end

-- PoB takes the first set where the gem names none, which is the player's: his own gear would be counted on the Squire. Our fork
-- tells the two apart (`calcs.isSquireItemSet`, `Modules/CalcActiveSkill.lua`), for the auras of his gear too.
local function ownSet(gem)
	local set = build.itemsTab.itemSets[gem.skillMinionItemSet]
	return set and build.calcsTab.calcs.isSquireItemSet(build, set) and set or nil
end

--- His item set, nil when the build has no Squire or gives him none of his own.
function squire.itemSet()
	local gem = summoner()
	return gem and ownSet(gem)
end

local function fits(item, slot, set)
	local isHand = slot.weaponSet ~= nil
	return build.itemsTab:IsItemValidForSlot(item, weaponSetSlotName(slot.slotName, set.weaponSet), set, { })
		and (not isHand or itemLib.canEquipMinionWeapon(MINION, item)) and true or false
end

local function heldIn(slot, set)
	return set and set[weaponSetSlotName(slot.slotName, set.weaponSet)].selItemId or 0
end

-- A socket in an item is there while the item has it.
local function isThere(slot, set)
	if not slot.parentSlot then
		return true
	end
	local item = build.itemsTab.items[heldIn(slot.parentSlot, set)]
	return item ~= nil and tonumber(slot.slotName:match("%d+$")) <= (item.jewelSocketCount or 0)
end

-- PoB's slot of the player that has the name, when a Squire has one too.
local function likeSlot(name)
	local slot = build.itemsTab.slots[name]
	local base = slot and slot.parentSlot or slot
	return base and uses[base.slotName] and slot or nil
end

-- PoB has no slot control for a set that is not active: this one answers what kinds-items.lua asks of a slot.
local function slotIn(like, gem, set)
	local slot = { slotName = squire.PREFIX .. like.slotName, slotNum = like.slotNum, selItemId = heldIn(like, set) }
	function slot.shown()
		return isThere(like, set)
	end
	function slot.accepts(item)
		return fits(item, like, set or build.itemsTab:CreateItemSet(-1))
	end
	function slot.SetSelItemId(self, id)
		if not set then
			set = build.itemsTab:NewItemSet(nil, MINION)
			gem.skillMinionItemSet, gem.skillMinionItemSetCalcs = set.id, set.id
		end
		set[weaponSetSlotName(like.slotName, set.weaponSet)].selItemId = id
		self.selItemId = id
	end
	function slot.Populate() end
	return slot
end

--- His slot of the name "Squire <PoB's slot>", nil when the build has no Squire or he has no such slot.
function squire.slotNamed(name)
	local like = uses and name:sub(1, #squire.PREFIX) == squire.PREFIX and likeSlot(name:sub(#squire.PREFIX + 1))
	local gem = like and summoner()
	return gem and slotIn(like, gem, ownSet(gem)) or nil
end

--- The slot of a name, the player's or his, nil when the build has none of it.
function squire.slotOf(name)
	return build.itemsTab.slots[name] or squire.slotNamed(name)
end

--- What he wears, in the order of PoB's slots: `{ slot, item, use, cause }`.
function squire.equipped()
	local set, list = squire.itemSet(), { }
	for _, like in ipairs(set and build.itemsTab.orderedSlots or { }) do
		local isFirst = not like.weaponSet or like.weaponSet == 1
		local item = isFirst and likeSlot(like.slotName) and build.itemsTab.items[heldIn(like, set)]
		if item then
			local use, cause = "on", nil
			if not isThere(like, set) then
				use = "no-slot"
			elseif like.weaponSet and not itemLib.canEquipMinionWeapon(MINION, item) then
				use, cause = "disabled", "a Squire, who takes shields and melee weapons without talismans"
			end
			list[#list + 1] = { slot = slotIn(like, nil, set), item = item, use = use, cause = cause }
		end
	end
	return list
end

local function placeOf(gem, group)
	for i, skill in ipairs(group.displaySkillList or { }) do
		if skill.activeEffect.srcInstance == gem then
			return i
		end
	end
end

-- PoB's whole pass with him as the main skill. The choice, the lists the window shows and PoB's cache stand as before after it.
local function passOf(group, position, place)
	local held = { main = build.mainSocketGroup, skill = group.mainActiveSkill, cache = GlobalCache.cachedData, lists = { } }
	for each, other in ipairs(build.skillsTab.socketGroupList) do
		held.lists[each] = other.displaySkillList
	end
	build.mainSocketGroup, group.mainActiveSkill = position, place
	GlobalCache.cachedData = { MAIN = { }, CALCS = { }, CALCULATOR = { } }
	local env = build.calcsTab.calcs.buildOutput(build, "MAIN")
	build.mainSocketGroup, group.mainActiveSkill = held.main, held.skill
	GlobalCache.cachedData = held.cache
	for each, other in ipairs(build.skillsTab.socketGroupList) do
		other.displaySkillList = held.lists[each]
	end
	return env
end

local last = { }

-- The calculation he is the main skill of. One pass serves every reader of the same state of the build.
local function calculated()
	local main = build.calcsTab.mainEnv
	if last.main ~= main then
		local gem, group, position = summoner()
		local place = gem and placeOf(gem, group)
		local env
		if place then
			env = main.player.mainSkill.activeEffect.srcInstance == gem and main or passOf(group, position, place)
		end
		last = { main = main, env = env }
	end
	return last.env
end

--- PoB's actor for him as calculated, and the calculation. Nil when he is not or wears nothing of his own.
function squire.actor()
	local env = #squire.equipped() > 0 and calculated() or nil
	return env and env.minion or nil, env
end

-- What he deals with each of his skills, by a pass of its own each, in the order his gem names one by (`skillMinionSkill`).
local function damages(actor)
	local gem, group, position = summoner()
	local place, held, list = placeOf(gem, group), gem.skillMinionSkill, { }
	for i, skill in ipairs(actor.activeSkillList) do
		gem.skillMinionSkill = i
		local his = passOf(group, position, place).minion
		local damage = not his.mainSkill.disableReason and his.output.CombinedDPS or 0
		list[i] = { skill = StripEscapes(skill.activeEffect.grantedEffect.name), damage = damage }
	end
	gem.skillMinionSkill = held
	return list
end

local function strongest(list)
	local best = 1
	for i, one in ipairs(list) do
		best = one.damage > list[best].damage and i or best
	end
	return best
end

-- His skill with the most damage while the measured one has none. Nil when that one has some, or none has.
local function stronger(actor)
	if last.stronger == nil then
		local isNothing = (actor.output.CombinedDPS or 0) == 0 and #actor.activeSkillList > 1
		local list = isNothing and damages(actor)
		local best = list and list[strongest(list)]
		last.stronger = best and best.damage > 0 and best or false
	end
	return last.stronger or nil
end

--- Chooses the skill of his with the most damage: what was chosen (`HisSkill`, squire-facts.ts) and its place. Nil when there is no choice, or none has damage.
function squire.chooseSkill()
	local actor = squire.actor()
	if not actor or #actor.activeSkillList < 2 then
		return nil
	end
	local list = damages(actor)
	local best = strongest(list)
	local chosen = table.remove(list, best)
	if chosen.damage == 0 then
		return nil
	end
	summoner().skillMinionSkill = best
	return { skill = chosen.skill, damage = chosen.damage, others = encode.list(list) }, best
end

-- From where to where the gems of the active skill set stand in the build's text.
local function activeGems(xml)
	local id = '%sid="' .. tostring(build.skillsTab.activeSkillSetId) .. '"'
	for tag, after in xml:gmatch("(<SkillSet%s[^>]*>)()") do
		if tag:find(id) then
			return after, tag:find("/>$") and after or xml:find("</SkillSet>", after, true) or #xml
		end
	end
	return 1, #xml
end

-- The one gem there that summons him: its place and its tag.
local function gemInText(xml)
	local from, to = activeGems(xml)
	local at, tag
	for first, found in xml:gmatch("()(<Gem%s[^>]*>)") do
		if first >= from and first < to and found:find('%sskillId="' .. SKILL .. '"') then
			if tag then
				return nil
			end
			at, tag = first, found
		end
	end
	return at, tag
end

--- For a text from outside whose gem does not say which of his skills is the main one: what was chosen, and the text that says it.
--- Nil when it says one, and no text when that is the first, which PoB takes by itself.
function squire.chosenInText(xml)
	local at, tag = gemInText(xml)
	if not tag or tag:find('%sskillMinionSkill="%d') then
		return nil
	end
	local told, place = squire.chooseSkill()
	if not told or place == 1 then
		return told
	end
	local named = tag:gsub('%sskillMinionSkill="[^"]*"', ""):gsub("^<Gem", '<Gem skillMinionSkill="' .. place .. '"')
	return told, xml:sub(1, at - 1) .. named .. xml:sub(at + #tag)
end

--- Adds to the outputs of an actor that both weapons hit in each use of a skill PoB shows as an average: its `AverageDamage` is the mean of the two then
--- (`Modules/CalcOffence.lua`, "Hits with both weapons"). answers/value.ts reads it. No key for any other skill.
function squire.addBothWeapons(actor, prefix, to)
	local skill = actor and actor.mainSkill
	local statSet = skill and skill.activeEffect.statSet
	local flags = statSet and statSet.skillFlags or skill and skill.skillFlags
	if flags and flags.bothWeaponAttack and skill.skillData.doubleHitsWhenDualWielding and skill.skillData.showAverage then
		to[prefix .. "HitsWithBothWeapons"] = true
	end
	return to
end

--- Puts his outputs into `to` as `Squire.<name>`. The player's gear on him is no number of his: his `Minion.` ones go then, and the sum that counts him.
function squire.addOutputs(to)
	local gem, group = summoner()
	if not gem then
		return to
	end
	local actor = squire.actor()
	for _, name in ipairs(actor and OUTPUTS or { }) do
		to["Squire." .. name] = actor.output[name]
	end
	squire.addBothWeapons(actor, "Squire.", to)
	if not actor and group.includeInFullDPS then
		to.FullDPS, to.FullDotDPS = nil, nil
	end
	local main = build.calcsTab.mainEnv.player.mainSkill
	if not actor and main.activeEffect.grantedEffect.id == SKILL then
		for name in pairs(to) do
			if name:find("^Minion%.") then
				to[name] = nil
			end
		end
	end
	return to
end

--- Puts into `to` what PoB assumes of him while the config is silent, by the name of the option: he used every different skill PoB takes for him.
--- PoB shows it in the option's tooltip alone (`Modules/CalcPerform.lua`, initMinionModDB).
function squire.addAssumed(to)
	if squire.actor() then
		to.squireSkillsUsed = calculated().player.modDB.multipliers.SquireSkillsUsed
	end
	return to
end

local ATTRIBUTES = {
	{ what = "str", name = "Str", asked = "strMod", words = "Strength" },
	{ what = "dex", name = "Dex", asked = "dexMod", words = "Dexterity" },
	{ what = "int", name = "Int", asked = "intMod", words = "Intelligence" },
}

-- PoB's names of the two lines of his gem that give him attributes (`Modules/CalcPerform.lua`, initMinionModDB).
local GEM_PARTS = { ["Summon Squire"] = "gem", ["Summon Squire Gem Attributes"] = "socketed" }

-- His attributes, each with the parts it is made of. Without gear of his own PoB counts the player's on him: nil then.
local function attributes()
	local actor = squire.actor()
	if not actor then
		return nil
	end
	local list = { }
	for _, each in ipairs(ATTRIBUTES) do
		local total = actor.output[each.name] or 0
		local from = { gem = 0, socketed = 0, gear = 0, rest = total }
		for _, row in ipairs(actor.modDB:Tabulate("BASE", nil, each.name)) do
			local source = row.mod.source or ""
			local part = GEM_PARTS[source] or source:find("^Item:") and "gear"
			if part then
				from[part] = from[part] + row.value
				from.rest = from.rest - row.value
			end
		end
		list[each.what] = { total = total, from = from }
	end
	return list
end

-- What he lacks to wear the item. An attribute is judged only where it is known: he has a set of his own.
local function lacks(item)
	local env, list = calculated(), { }
	local actor = env and env.minion
	if not actor then
		return list
	end
	local asked = item.requirements
	if (asked.level or 0) > actor.level then
		list[1] = { what = "level", words = "level " .. asked.level, need = asked.level, have = actor.level }
	end
	if not squire.itemSet() then
		return list
	end
	local scale = needs.scale(actor.modDB, item.base)
	-- "Strength can satisfy other Attribute Requirements of Melee Weapons and Melee Skills": he takes no other weapon.
	local byStrength = item.base.weapon and actor.modDB:Flag(nil, "StrengthSatisfiesMeleeWeaponsAndSkills")
	for _, each in ipairs(ATTRIBUTES) do
		local need, have = math.floor((asked[each.asked] or 0) * scale), actor.output[each.name] or 0
		if need > (byStrength and math.max(have, actor.output.Str or 0) or have) then
			list[#list + 1] = { what = each.what, words = need .. " " .. each.words, need = need, have = have }
		end
	end
	return list
end

--- Why he cannot wear the item, "needs 127 Dexterity, the Squire has 88", nil when he can or when what he has is not known.
function squire.cannotWear(item)
	local told = { }
	for i, lack in ipairs(lacks(item)) do
		told[i] = "needs " .. lack.words .. ", the Squire has " .. lack.have
	end
	return told[1] and table.concat(told, "; ") or nil
end

-- The needs of what he wears that he does not meet: PoB counts the item all the same.
local function unmet()
	local list = { }
	for _, held in ipairs(squire.actor() and squire.equipped() or { }) do
		for _, lack in ipairs(lacks(held.item)) do
			list[#list + 1] = { slot = held.slot.slotName, what = lack.what, need = lack.need, have = lack.have }
		end
	end
	return encode.list(list)
end

--- What he is, for the facts (`SquireFacts`, protocol.ts). Nil without him. `readIn(env)` lists the options PoB shows after a calculation.
function squire.read(readIn)
	local gem = summoner()
	if not gem then
		return nil
	end
	local set, actor = squire.itemSet(), squire.actor()
	local skill, rage = actor and actor.mainSkill, actor and actor.output.MaximumRage
	return {
		itemSetId = encode.orNull(set and set.id),
		itemSet = encode.orNull(set and #squire.equipped() > 0 and (set.title or "") or nil),
		skill = encode.orNull(skill and StripEscapes(skill.activeEffect.grantedEffect.name) or nil),
		level = encode.orNull(actor and actor.level),
		attributes = encode.orNull(attributes()),
		unmet = unmet(),
		disabled = encode.orNull(skill and skill.disableReason and StripEscapes(skill.disableReason) or nil),
		stronger = encode.orNull(actor and stronger(actor)),
		-- PoB counts it only where something of his can give it (`Modules/CalcPerform.lua`, `CanGainRage`).
		rage = encode.orNull(rage and { now = actor.output.Rage, most = rage }),
		read = actor and readIn(calculated()) or encode.list({ }),
	}
end

package.loaded["ew.squire"] = squire
