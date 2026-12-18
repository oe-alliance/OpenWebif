##########################################################################
# OpenWebif: config
##########################################################################
# Copyright (C) 2011 - 2025 E2OpenPlugins, jbleyel
#
# This program is free software; you can redistribute it and/or modify it
# under the terms of the GNU General Public License as published by
# the Free Software Foundation; either version 3 of the License, or
# (at your option) any later version.
#
# This program is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
# GNU General Public License for more details.
#
# You should have received a copy of the GNU General Public License
# along with this program; if not, write to the Free Software Foundation,
# Inc., 51 Franklin Street, Fifth Floor, Boston MA 02110-1301, USA.
##########################################################################

from datetime import datetime, timezone
from gettext import dgettext
from os import listdir
from os.path import exists, dirname, basename, join
from time import time
from xml.etree.ElementTree import parse

from enigma import eEnv
from Components.SystemInfo import BoxInfo, SystemInfo
from Components.config import config, ConfigBoolean

try:
	from Components.config import setupOnSave  # Get setupOnSave if available otherwise fallback to empty dict
except ImportError:
	setupOnSave = {}


from ... import _
from ..utilities import get_config_attribute

TRANSLATE = {
	"<default>": _("<Default movie location>"),
	"<current>": _("<Current movie list location>"),
	"<timer>": _("<Last timer location>")
}


def addCollapsedMenu(name):
	tags = config.OpenWebif.webcache.collapsedmenus.value.split("|")
	if name not in tags:
		tags.append(name)

	config.OpenWebif.webcache.collapsedmenus.value = "|".join(tags).strip("|")
	config.OpenWebif.webcache.collapsedmenus.save()

	return {
		"result": True
	}


def removeCollapsedMenu(name):
	tags = config.OpenWebif.webcache.collapsedmenus.value.split("|")
	if name in tags:
		tags.remove(name)

	config.OpenWebif.webcache.collapsedmenus.value = "|".join(tags).strip("|")
	config.OpenWebif.webcache.collapsedmenus.save()

	return {
		"result": True
	}


def getCollapsedMenus():
	return {
		"result": True,
		"collapsed": config.OpenWebif.webcache.collapsedmenus.value.split("|")
	}


def getShowName():
	return {
		"result": True,
		"showname": config.OpenWebif.identifier.value
	}


def getCustomName():
	return {
		"result": True,
		"customname": config.OpenWebif.identifier_custom.value
	}


def getBoxName():
	return {
		"result": True,
		"boxname": config.OpenWebif.identifier_text.value
	}


def getJsonFromConfig(cnf):
	if cnf.__class__.__name__ in ("ConfigSelectionInteger", "ConfigSelectionNumber", "ConfigSelection"):
		if isinstance(cnf.choices.choices, dict):
			choices = []
			for choice in cnf.choices.choices:
				choices.append((choice, _(cnf.choices.choices[choice])))
		elif isinstance(cnf.choices.choices[0], tuple):
			choices = []
			for choice_tuple in cnf.choices.choices:
				name = choice_tuple[1]
				if name.startswith("<") and name.endswith(">"):
					name = TRANSLATE.get(choice_tuple[0], name)
					name = name.replace("<", "&lt;").replace(">", "&gt;")
				choices.append((choice_tuple[0], _(name)))
		else:
			choices = []
			for choice in cnf.choices.choices:
				choices.append((choice, _(choice)))

		return {
			"result": True,
			"type": "select",
			"choices": choices,
			"current": str(cnf.value)
		}
	elif isinstance(cnf, ConfigBoolean):
		return {
			"result": True,
			"type": "checkbox",
			"current": cnf.value
		}
	elif cnf.__class__.__name__ == "ConfigSet":
		return {
			"result": True,
			"type": "multicheckbox",
			"choices": cnf.choices.choices,
			"current": cnf.value
		}

	elif cnf.__class__.__name__ == "ConfigNumber":
		return {
			"result": True,
			"type": "number",
			"current": cnf.value
		}
	elif cnf.__class__.__name__ == "ConfigInteger":
		return {
			"result": True,
			"type": "number",
			"current": cnf.value,
			"limits": (cnf.limits[0][0], cnf.limits[0][1])
		}

	elif cnf.__class__.__name__ == "ConfigPassword":  # Write only, the value is never sent.
		return {
			"result": True,
			"type": "password",
			"isset": bool(cnf.value)
		}
	elif cnf.__class__.__name__ in ("ConfigText", "ConfigDirectory"):
		return {
			"result": True,
			"type": "text",
			"current": cnf.value
		}
	elif cnf.__class__.__name__ == "ConfigSlider":
		return {
			"result": True,
			"type": "slider",
			"current": cnf.value,
			"increment": cnf.increment,
			"limits": (cnf.min, cnf.max)
		}
	elif cnf.__class__.__name__ == "ConfigNothing":
		return None

	print(f"[OpenWebif] Unknown class '{cnf.__class__.__name__}'")
	return {
		"result": False,
		"type": "unknown"
	}


def saveConfig(path, value, save):
	oldValue = None
	try:
		cnf = get_config_attribute(path, root_obj=config)
		oldValue = cnf.value
	except Exception as exc:
		print(f"[OpenWebif] saveConfig Error : {exc}")
		return {
			"result": False,
			"message": "I'm sorry Dave, I'm afraid I can't do that"
		}

	try:
		if cnf.__class__.__name__ in ("ConfigBoolean", "ConfigEnableDisable", "ConfigYesNo"):
			cnf.value = value == "true"
		elif cnf.__class__.__name__ == "ConfigSet":
			values = cnf.value
			if int(value) in values:
				values.remove(int(value))
			else:
				values.append(int(value))
			cnf.value = values
		elif cnf.__class__.__name__ == "ConfigNumber":
			cnf.value = int(value)
		elif cnf.__class__.__name__ in ("ConfigInteger", "TconfigInteger"):
			cnf_min = int(cnf.limits[0][0])
			cnf_max = int(cnf.limits[0][1])
			cnf_value = int(value)
			if cnf_value < cnf_min:
				cnf_value = cnf_min
			elif cnf_value > cnf_max:
				cnf_value = cnf_max
			cnf.value = cnf_value
		elif cnf.__class__.__name__ in ("ConfigSlider"):
			cnf_min = int(cnf.min)
			cnf_max = int(cnf.max)
			cnf_value = int(value)
			if cnf_value < cnf_min:
				cnf_value = cnf_min
			elif cnf_value > cnf_max:
				cnf_value = cnf_max
			cnf.value = cnf_value
		else:
			cnf.value = value
		if save:
			cnf.save()
		configfiles.reload()
	except Exception as e:
		print(f"[OpenWebif] saveConfig Error : {e}")
		return {
			"result": False
		}

	if cnf.__class__.__name__ == "ConfigPassword":  # Keep the keys, never send a password back.
		return {
			"result": True,
			"value": "",
			"oldValue": "",
			"saved": ""
		}
	return {
		"result": True,
		"value": cnf.value,
		"oldValue": oldValue,
		"saved": cnf.saved_value
	}


def cancelConfigBatch(keys, section):
	if not keys or not isinstance(keys, list):
		return {
			"result": False,
			"message": "Invalid keys format"
		}

	errors = []
	successful = 0

	for path in keys:
		try:
			cnf = get_config_attribute(path, root_obj=config)
		except Exception as exc:
			print(f"[OpenWebif] cancelConfigBatch Error for {path}: {exc}")
			errors.append(f"Config '{path}' not found")
			continue

		print(f"[OpenWebif] cancelConfigBatch canceling {path}")
		print(f"[OpenWebif] cancelConfigBatch current value of {path} is {cnf.value}")

		try:
			cnf.cancel()
			successful += 1
		except Exception as e:
			print(f"[OpenWebif] cancelConfigBatch Error for {path}: {e}")
			errors.append(f"Error canceling '{path}': {str(e)}")

		print(f"[OpenWebif] cancelConfigBatch new value of {path} is {cnf.value}")

	try:
		configfiles.reloadSection(section)
	except Exception as e:
		print(f"[OpenWebif] cancelConfigBatch reload error: {e}")
		return {"result": False, "message": str(e)}
	return {"result": True}


def saveConfigBatch(keys, section):
	if not keys or not isinstance(keys, list):
		return {
			"result": False,
			"message": "Invalid keys format"
		}

	errors = []
	successful = 0

	for path in keys:
		try:
			cnf = get_config_attribute(path, root_obj=config)
		except Exception as exc:
			print(f"[OpenWebif] saveConfigBatch Error for {path}: {exc}")
			errors.append(f"Config '{path}' not found")
			continue

		try:
			cnf.save()
			successful += 1
		except Exception as e:
			print(f"[OpenWebif] saveConfigBatch Error for {path}: {e}")
			errors.append(f"Error saving '{path}': {str(e)}")

	try:
		configfiles.reloadSection(section)
	except Exception as e:
		print(f"[OpenWebif] saveConfigBatch reload error: {e}")
		errors.append("Error reloading configuration")

	if section in setupOnSave:
		try:
			callback = setupOnSave.get(section)
			if callback and callable(callback):
				callback()
		except Exception as e:
			print(f"[OpenWebif] saveConfigBatch callback error for section '{section}': {e}")

	return {
		"result": successful > 0 and len(errors) == 0,
		"successful": successful,
		"total": len(keys),
		"errors": errors if errors else []
	}


def getConfigs(key):
	configs = []
	title = None
	config_entries = None
	pluginLanguageDomain = None
	if len(configfiles.sections) == 0:
		configfiles.parseConfigFiles()
	if key in configfiles.section_config:
		config_entries = configfiles.section_config[key][1]
		title = configfiles.section_config[key][0]
		pluginLanguageDomain = configfiles.section_config[key][2]
	if config_entries:
		pendingHeading = None
		for entry in config_entries:
			try:
				# An item without a config value is a heading like in Setup.py. It is only shown when an option follows.
				data = getJsonFromConfig(eval(entry.text)) if entry.text and entry.text.strip() else {"result": True, "type": "heading"}  # nosec
				if data is None:
					continue
				# print("[OpenWebif] -D- config entry: %s" % entry.text)
				text = entry.get("text", "")
				if text and pluginLanguageDomain:
					newtext = dgettext(pluginLanguageDomain, text)
					if text == newtext:
						newtext = _(text)
					text = newtext
				else:
					text = _(text)
				values = [x for x in entry.get("data", "").split(",") if x]
				if values and text.count("%s") == len(values):  # Same as Setup.formatItemText
					text = text % tuple(values)
				if "limits" in data:
					text = f"{text} ({data['limits'][0]} - {data['limits'][1]})"
				item = {
					"description": text,
					"path": entry.text or "",
					"indent": int(entry.get("indent", 0) or 0),
					"data": data
				}
				if data["type"] == "heading":
					pendingHeading = item
					continue
				if pendingHeading:
					configs.append(pendingHeading)
					pendingHeading = None
				configs.append(item)
			except Exception:
				pass
	return {
		"result": True,
		"configs": configs,
		"title": title,
		"key": key
	}


def getConfigsSections():
	if len(configfiles.sections) == 0:
		configfiles.parseConfigFiles()
	return {
		"result": True,
		"sections": configfiles.sections
	}


def privSettingValues(prefix, top, result):
	for (key, val) in list(top.items()):
		name = prefix + "." + key
		if isinstance(val, dict):
			privSettingValues(name, val, result)
		elif isinstance(val, tuple):
			result.append((name, val[0]))
		else:
			result.append((name, val))


def getSettings():
	configkeyval = []
	privSettingValues("config", config.saved_value, configkeyval)
	configkeynames = [name[0] for name in configkeyval]
	# add default values for some important settings
	for name in ("recording.margin_before", "recording.margin_after", "recording.zap_margin_before", "recording.zap_margin_after"):
		if name not in configkeynames:
			try:
				cnf = get_config_attribute(f"config.{name}", root_obj=config)
				if cnf:
					configkeyval.append((f"{name}", cnf.default))
			except AttributeError:
				pass

	try:
		streamRelay = []
		with open("/etc/enigma2/whitelist_streamrelay") as fd:
			streamRelay = [line.strip() for line in fd.readlines()]
		if streamRelay:
			configkeyval.append(("whitelist_streamrelay", ",".join(streamRelay)))
	except OSError:
		pass

	return {
		"result": True,
		"settings": configkeyval
	}


def getUtcOffset():
    offset = datetime.fromtimestamp(time(), tz=timezone.utc).astimezone().utcoffset().total_seconds()
    hours, minutes = divmod(round(offset / 900) * 900, 3600)
    return {"result": True, "utcoffset": f"{int(hours):+03}{int(minutes / 60):02}"}


class ConfigFiles:
	def __init__(self):
		self.allowedsections = ["usage", "userinterface", "recording", "subtitlesetup", "autolanguagesetup", "avsetup", "harddisk", "keyboard", "timezone", "time", "osdsetup", "epgsetup", "display", "remotesetup", "softcamsetup", "logs", "timeshift", "channelselection", "epgsettings", "softwareupdate", "pluginbrowsersetup"]
		self.setupfiles = []
		self.sections = []
		self.itemstoadd = []
		self.section_config = {}
		self.getConfigFiles()

	def reload(self):
		self.section_config = {}
		self.sections = []
		self.parseConfigFiles()

	def reloadSection(self, key):
		self.section_config.pop(key, None)
		self.sections = [s for s in self.sections if s["key"] != key]
		for setupfileName, pluginLanguageDomain in self.setupfiles:
			if not exists(setupfileName):
				continue
			setupfile = open(setupfileName)
			setupdom = parse(setupfile)  # nosec
			setupfile.close()
			for section in setupdom.getroot().findall("setup"):
				if section.get("key") != key:
					continue
				requires = section.get("requires")
				if requires and not BoxInfo.getItem(requires, False):
					break
				self.itemstoadd = []
				self.addItems(section)
				configs = list(self.itemstoadd)
				if configs:
					title = section.get("title", "") or ""
					allowDefault = section.get("allowDefault", "0").lower() in ("1", "enabled", "on", "true", "yes")
					if pluginLanguageDomain:
						newtitle = dgettext(pluginLanguageDomain, title)
						title = newtitle if newtitle != title else _(title)
					else:
						title = _(title)
					self.section_config[key] = (title, configs, pluginLanguageDomain)
					self.sections.append({"key": key, "description": title, "allowDefault": allowDefault})
					self.sections = sorted(self.sections, key=lambda s: s["description"])
				break

	def getConfigFiles(self):
		setupfiles = [eEnv.resolve('${datadir}/enigma2/setup.xml')]
		locations = ('SystemPlugins', 'Extensions')
		libdir = eEnv.resolve('${libdir}')
		for location in locations:
			plugins = listdir(f'{libdir}/enigma2/python/Plugins/{location}')
			for plugin in plugins:
				setupfiles.append(f'{libdir}/enigma2/python/Plugins/{location}/{plugin}/setup.xml')
		for setupfile in setupfiles:
			if exists(setupfile):
				plugindir = dirname(setupfile)
				pluginLanguageDomain = None
				if exists(join(plugindir, "locale")):
					pluginLanguageDomain = basename(plugindir)
				self.setupfiles.append((setupfile, pluginLanguageDomain))

	def includeElement(self, element):
		itemlevel = int(element.get("level", 0))
		if itemlevel > config.usage.setup_level.index:  # The item is higher than the current setup level.
			return False
		requires = element.get("requires")
		if requires:
			for require in [x.strip() for x in requires.split(";")]:
				negate = require.startswith("!")
				if negate:
					require = require[1:]
				if require.startswith("config."):
					try:
						result = eval(require)
						result = bool(result.value and str(result.value).lower() not in ("0", "disable", "false", "no", "off"))
					except Exception:
						return False
				else:
					result = SystemInfo.get(requires, False)
				if require and negate == result:  # The item requirements are not met.
					return False
		conditional = element.get("conditional")
		if conditional:
			try:
				if not bool(eval(conditional)):
					return False
			except Exception:
				return False
		return True

	def addItems(self, parentnode, including=True):
		for element in parentnode:
			if not element.tag:
				continue
			if element.tag in ("elif", "else") and including:
				break  # End of succesful if/elif branch - short-circuit rest of children.
			include = self.includeElement(element)
			if element.tag == "item":
				if including and include:
					self.itemstoadd.append(element)
			elif element.tag == "if":
				if including:
					self.addItems(element, including=include)
			elif element.tag == "elif":
				including = include
			elif element.tag == "else":
				including = True

	def parseConfigFiles(self):
		sections = []
		for setupfileName, pluginLanguageDomain in self.setupfiles:
			# print("[OpenWebif] loading configuration file : %s" % setupfile)
			setupfile = open(setupfileName)
			setupdom = parse(setupfile)  # nosec
			setupfile.close()
			xmldata = setupdom.getroot()

			for section in xmldata.findall("setup"):
				configs = []
				requires = section.get("requires")
				if requires and not BoxInfo.getItem(requires, False):
					continue
				key = section.get("key")
				if key not in self.allowedsections:
					showopenwebif = section.get("showOpenWebif") or section.get("showOpenWebIf") or section.get("showOpenWebIF") or "0"
					if showopenwebif.lower() in ("1", "showopenwebif", "enabled", "on", "true", "yes"):
						self.allowedsections.append(key)
					else:
						continue
				# print("[OpenWebif] loading configuration section : %s" % key)

				self.itemstoadd = []
				self.addItems(section)
				for entry in self.itemstoadd:
					configs.append(entry)

				if configs:
					title = section.get("title")
					allowDefault = section.get("allowDefault", "0").lower() in ("1", "enabled", "on", "true", "yes")

					if pluginLanguageDomain:
						newtitle = dgettext(pluginLanguageDomain, title)
						if newtitle == title:
							newtitle = _(title)
						title = newtitle
					else:
						title = _(title)

					sections.append({
						"key": key,
						"description": title,
						"allowDefault": allowDefault
					})
					#title = _(section.get("title", ""))
					if title is None:
						title = ""
					self.section_config[key] = (title, configs, pluginLanguageDomain)
		sections = sorted(sections, key=lambda k: k['description'])
		self.sections = sections


configfiles = ConfigFiles()
