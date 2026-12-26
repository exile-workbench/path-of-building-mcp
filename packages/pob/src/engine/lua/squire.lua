-- The Squire of PoE2 (S40 R16a): a companion who wears an item set of his own and uses the gems of his group. PoB counts a minion
-- only while its skill is the main one, so he is measured in a pass of his own. Everything here is nil or empty without him.
local encode = require("ew.encode")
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

--- PoB's actor for him as calculated, nil when he is not or wears nothing of his own.
function squire.actor()
	return #squire.equipped() > 0 and calculated() and calculated().minion or nil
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

--- What he is, for the facts (`SquireFacts`, protocol.ts). Nil without him. `readIn(env)` lists the options PoB shows after a calculation.
function squire.read(readIn)
	local gem = summoner()
	if not gem then
		return nil
	end
	local set, actor = squire.itemSet(), squire.actor()
	local skill = actor and actor.mainSkill
	return {
		itemSetId = encode.orNull(set and set.id),
		itemSet = encode.orNull(set and #squire.equipped() > 0 and (set.title or "") or nil),
		skill = encode.orNull(skill and StripEscapes(skill.activeEffect.grantedEffect.name) or nil),
		disabled = encode.orNull(skill and skill.disableReason and StripEscapes(skill.disableReason) or nil),
		read = actor and readIn(calculated()) or encode.list({ }),
	}
end

package.loaded["ew.squire"] = squire
