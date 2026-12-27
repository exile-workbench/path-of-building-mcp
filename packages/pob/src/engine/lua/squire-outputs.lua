-- Every plain number PoB counts for the Squire, for a caller who names one. squire.lua tells the few that stand among the outputs of the build.
local squire = require("ew.squire")
local hisOutputs = { }

local PREFIX = "Squire."
local HANDS = { "MainHand", "OffHand" }
local ELEMENTS = { "Fire", "Cold", "Lightning" }

local function copyNew(from, prefix, to)
	for name, value in pairs(from) do
		local kind = type(value)
		if type(name) == "string" and (kind == "number" or kind == "boolean" or kind == "string") and to[prefix .. name] == nil then
			to[prefix .. name] = value
		end
	end
end

-- PoB's own steps for the resistance a hit meets (`Modules/CalcOffence.lua`, `calcResistForType`), every curse and exposure in it.
local function resistanceOf(name, both, cfg, enemy, env)
	local resist = enemy:Override(cfg, name)
	if not resist and env.modDB:Flag(nil, "Enemy" .. name .. "EqualToYours") then
		resist = env.player.output[name]
	elseif not resist then
		resist = enemy:Sum("BASE", cfg, name, both) * math.max(calcLib.mod(enemy, cfg, name, both), 0)
	end
	local most = data.misc.EnemyMaxResist
	if not enemy:Flag(nil, "DoNotChangeMaxResFromConfig") then
		most = math.min(math.max(env.configInput["enemy" .. name] or most, most), data.misc.MaxResistCap)
	end
	return math.max(math.min(resist, most), data.misc.ResistFloor)
end

-- What PoB counts here in ways of its own: the resistance of another type, or a chance to turn it round. The multiplier it tells holds that.
local function isOwnWay(mods, cfg, damageType)
	if damageType == "Chaos" then
		return mods:Flag(cfg, "ChaosDamageUsesLowestResistance") or mods:Flag(cfg, "ChaosDamageUsesHighestResistance")
	end
	return mods:Flag(cfg, "ElementalDamageUsesLowestResistance") or mods:Sum("CHANCE", cfg, "HitsInvertEleResChance") > 0
end

-- PoB keeps neither the resistance nor what his penetration leaves of it as an output (the same file, `calcHitResist`).
local function addResistance(to, damageType, actor, env)
	local skill = actor.mainSkill
	local mods, cfg = skill.skillModList, skill.weapon1Cfg or skill.skillCfg
	local isElement = damageType ~= "Chaos"
	local name = damageType .. "Resist"
	local resist = resistanceOf(name, isElement and "ElementalResist" or nil, cfg, actor.enemy.modDB, env)
	local through = mods:Sum("BASE", cfg, damageType .. "Penetration", isElement and "ElementalPenetration" or nil)
	local least = isElement and mods:Sum("BASE", cfg, damageType .. "PenetrationMinimum", "ElementalPenetrationMinimum") or 0
	local isIgnored = mods:Flag(cfg, "Ignore" .. name .. "ance", isElement and "IgnoreElementalResistances" or nil)
		or actor.enemy.modDB:Flag(nil, "SelfIgnore" .. name .. "ance")
	local left = resist
	if isElement and mods:Flag(cfg, "CannotElePenIgnore") then
		left = resist
	elseif isIgnored then
		left = 0
	elseif isElement and resist >= 0 and env.modDB:Flag(cfg, "IgnoreNonNegativeEleRes") then
		left = 0
	elseif resist > least then
		left = math.max(resist - through, least)
	end
	to[PREFIX .. "Enemy" .. name] = resist
	if not isOwnWay(mods, cfg, damageType) then
		to[PREFIX .. "Enemy" .. name .. "AfterPenetration"] = left
	end
end

--- Each by `Squire.<name>`, those of one hand by `Squire.MainHand.<name>`, and by the short name too while he hits with that hand alone. Nil without his gear.
function hisOutputs.read()
	local actor, env = squire.actor()
	if not actor then
		return nil
	end
	local to, used = { }, { }
	copyNew(actor.output, PREFIX, to)
	for _, hand in ipairs(HANDS) do
		local values = actor.output[hand]
		if values and next(values) then
			used[#used + 1] = values
			copyNew(values, PREFIX .. hand .. ".", to)
		end
	end
	if #used == 1 then
		copyNew(used[1], PREFIX, to)
	end
	for _, damageType in ipairs(ELEMENTS) do
		addResistance(to, damageType, actor, env)
	end
	addResistance(to, "Chaos", actor, env)
	return to
end

package.loaded["ew.squire-outputs"] = hisOutputs
