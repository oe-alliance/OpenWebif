##########################################################################
# OpenWebif: defaults
##########################################################################
# Copyright (C) 2022 - 2026 jbleyel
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

from glob import glob
from re import search, MULTILINE
from os import scandir, symlink
from os.path import dirname, exists, isdir, isfile, join as pathjoin, islink
import sys

from Components.Language import language
from Components.config import config as comp_config
from Components.Harddisk import harddiskmanager
from Components.Network import iNetwork
from Components.SystemInfo import BoxInfo
from Tools.Directories import isPluginInstalled
from Plugins.Extensions.OpenWebif import __version__

OPENWEBIFVER = f"OWIF {__version__}"

PLUGIN_NAME = 'OpenWebif'
PLUGIN_DESCRIPTION = "OpenWebif Configuration"
PLUGIN_WINDOW_TITLE = PLUGIN_DESCRIPTION

PLUGIN_ROOT_PATH = dirname(dirname(__file__))
PUBLIC_PATH = PLUGIN_ROOT_PATH + '/public'
VIEWS_PATH = PLUGIN_ROOT_PATH + '/controllers/views'

sys.path.insert(0, PLUGIN_ROOT_PATH)

STB_LANG = language.getLanguage()

MOBILEDEVICE = False

DEBUG_ENABLED = False


ROOTTV = '1:7:1:0:0:0:0:0:0:0:FROM BOUQUET "bouquets.tv" ORDER BY bouquet'

ROOTRADIO = '1:7:1:0:0:0:0:0:0:0:FROM BOUQUET "bouquets.radio" ORDER BY bouquet'

service_types_tv = '1:7:1:0:0:0:0:0:0:0:(type == 1) || (type == 17) || (type == 22) || (type == 25) || (type == 31) || (type == 134) || (type == 195) || (type == 211)'
service_types_radio = '1:7:2:0:0:0:0:0:0:0:(type == 2) || (type == 10)'


def setDebugEnabled(enabled):
	global DEBUG_ENABLED
	DEBUG_ENABLED = enabled


TRANSCODIDINGPROXY = isfile("/usr/bin/transtreamproxy")


def getExtEventInfoProvider():
	if STB_LANG[0:2] in ['ru', 'uk', 'lv', 'lt', 'et']:
		defaultvalue = 'Kinopoisk'
	elif STB_LANG[0:2] in ['cz', 'sk']:
		defaultvalue = 'CSFD'
	elif STB_LANG[0:5] in ['en_GB']:
		defaultvalue = 'TVguideUK'
	else:
		defaultvalue = 'IMDb'
	return defaultvalue


def setMobile(ismobile=False):
# TODO: do we need this?
	global MOBILEDEVICE
	MOBILEDEVICE = ismobile


def getViewsPath(file=""):
	if (comp_config.OpenWebif.webcache.responsive_enabled.value or MOBILEDEVICE) and exists(f"{VIEWS_PATH}/responsive") and not (file.startswith('web/') or file.startswith('/web/')):
		return f"{VIEWS_PATH}/responsive/{file}"
	else:
		return f"{VIEWS_PATH}/{file}"


def getPublicPath(file=""):
	return f"{PUBLIC_PATH}/{file}"


def getIP():
	for iface in iNetwork.getConfiguredAdapters():
		ip = iNetwork.getAdapterAttribute(iface, "ip")
		if ip and any(ip):  # Skip adapters without IPv4, e.g. eth0 without link
			return ".".join(str(x) for x in ip)
	return None


EXT_EVENT_INFO_SOURCE = getExtEventInfoProvider()


def getOpenwebifPackageVersion():
	control = glob('/var/lib/opkg/info/*openwebif.control')
	version = 'unknown'
	if control:
		with open(control[0]) as file:
			lines = file.read()
			try:
				version = search(r'^Version:\s*(.*)', lines, MULTILINE).group(1)
			except AttributeError:
				pass
	return version


def getTextInputSupport():
	try:
		from enigma import setPrevAsciiCode  # noqa: F401
		return True
	except ImportError:
		return False


def getDefaultRcu():
	remotetype = "standard"
	if comp_config.misc.rcused.value == 0:
		remotetype = "advanced"
	else:
		try:
			# FIXME remove HardwareInfo
			from Tools.HardwareInfo import HardwareInfo
			if HardwareInfo().get_device_model() in ("xp1000", "formuler1", "formuler3", "et9000", "et9200", "hd1100", "hd1200"):
				remotetype = "advanced"
		except:  # nosec # noqa: E722
			print("[OpenWebif] wrong hw detection")
	return remotetype


def isSettingEnabled(setting):
	return "checked" if getattr(comp_config.OpenWebif.webcache, setting).value else ""


def showPiconBackground():
	return "checked" if comp_config.OpenWebif.webcache.showpiconbackground.value else ""


def themeMode():
	return comp_config.OpenWebif.responsive_themeMode.value


def skinColor():
	return comp_config.OpenWebif.responsive_skinColor.value


def showPicons():
	return "checked" if comp_config.OpenWebif.webcache.showpicons.value else ""


def getCustomCSS(css):
	cssfilename = f"openwebif-{css}.css"
	csslinkpath = f"{css + '/' if css == 'modern' else ''}css/{cssfilename}"
	csssrcpath = pathjoin("/etc/enigma2", cssfilename)
	try:
		if isfile(csssrcpath):
			csspath = pathjoin(PUBLIC_PATH, csslinkpath)
			if islink(csspath):
				return csslinkpath
			else:
				symlink(csssrcpath, csspath)
				return csslinkpath
	except OSError as err:
		print(f"[OpenWebif] Error getCustomCSS : {err}")
	return ""


OPENWEBIFPACKAGEVERSION = getOpenwebifPackageVersion()

USERCSSCLASSIC = getCustomCSS("classic")

USERCSSMODERN = getCustomCSS("modern")

TEXTINPUTSUPPORT = getTextInputSupport()

DEFAULT_RCU = getDefaultRcu()

STREAMRELAY = hasattr(comp_config.misc, "softcam_streamrelay_url") and hasattr(comp_config.misc, "softcam_streamrelay_port")


class Globals:
	def __init__(self):
		self._piconMode = 0
		self._piconPath = self._getPiconPath()
		if self._piconMode == 0:
			harddiskmanager.on_partition_list_change.append(self.onPartitionChange)
		self._hasAutoTimer, self._hasAutoTimerChange, self._hasAutoTimerTest, self._atSearchTypes = self._getAutoTimer()
		self._hasVPS = isPluginInstalled("vps")
		self._hasSeries = isPluginInstalled("SeriesPlugin")
		self._lcnSupport = BoxInfo.getItem("distro") == "openatv" and self.getLCNVer() == 2
		self._lcd = BoxInfo.getItem("displaytype", "").startswith(("bwlcd", "colorlcd"))

	def initSession(self):
		self._transcodingNew = bool(BoxInfo.getItem("HasTranscodingSettings", False))
		self._transcoding = self._getTranscoding()
		self._webTV = self._transcoding
		self._live555Hls = self._getLive555Hls()
		self._live555Rtsp = self._getLive555Rtsp()
		if self._transcodingNew and BoxInfo.getItem("TranscodingSettingsLive555", False):
			settings = comp_config.plugins.transcodingsettings
			settings.rtsp.enabled.addNotifier(self.refreshTransocdingRTSP, initial_call=False, immediate_feedback=False, call_on_save_or_cancel=True)
			settings.hls.enabled.addNotifier(self.refreshTransocdingHLS, initial_call=False, immediate_feedback=False, call_on_save_or_cancel=True)
			settings.port.addNotifier(self.refreshTransocding, initial_call=False, immediate_feedback=False, call_on_save_or_cancel=True)
			settings.enabled.addNotifier(self.refreshTransocding, initial_call=False, immediate_feedback=False, call_on_save_or_cancel=True)

		for name, value in vars(self).items():
			print(f"[OWI] DEBUG SESSION {name} = {value}")

	def getLCNVer(self):
		ver = 1
		try:
			lines = []
			with open("/etc/enigma2/lcndb") as fd:
				lines = [line.strip().upper() for line in fd.readlines()]
			if lines and lines[0] == "#VERSION 2":
				ver = 2
		except OSError:
			pass
		return ver

	def _getTranscoding(self):
		if self._transcodingNew:
			return True
		if isfile("/proc/stb/encoder/0/bitrate") or exists("/dev/venc0"):
			return isPluginInstalled("TranscodingSetup") or isPluginInstalled("TransCodingSetup") or isPluginInstalled("MultiTransCodingSetup")
		return False

	def _getLive555Hls(self):
		if self._transcodingNew and BoxInfo.getItem("TranscodingSettingsLive555", False):
			setting = comp_config.plugins.transcodingsettings
			return bool(setting.enabled.value
				and setting.port.value == 8001
				and setting.hls.enabled.value
			)
		return False

	def _getLive555Rtsp(self):
		if self._transcodingNew and BoxInfo.getItem("TranscodingSettingsLive555", False):
			settings = comp_config.plugins.transcodingsettings
			return bool(settings.enabled.value
				and settings.port.value == 8001
				and settings.rtsp.enabled.value
			)
		return False

	def refreshTransocding(self, configItem):
		self._live555Hls = self._getLive555Hls()
		self._live555Rtsp = self._getLive555Rtsp()

	def refreshTransocdingRTSP(self, configItem):
		self._live555Rtsp = self._getLive555Rtsp()

	def refreshTransocdingHLS(self, configItem):
		self._live555Hls = self._getLive555Hls()

	def _getPiconPath(self):
		try:
			if comp_config.picon.mode.value:
				path = getattr(comp_config.picon, f"set{comp_config.picon.openwebif.value}")
				if exists(path):
					# print(f"[OpenWebif] Current Picon Path : {path}")
					self._piconMode = 1
					return path
		except Exception:
			pass

		# Use the picon folder that enigma2 itself uses, so OpenWebif shows the same picons as the TV
		try:
			from Components.Renderer.Picon import getDefaultPiconPath
			path = getDefaultPiconPath()
			if path and isdir(path):
				return pathjoin(path, "")
		except ImportError:
			pass

		# Alternative locations need to come first, as the default location always exists and needs to be the last resort
		# Sort alternative locations in order of likelyness that they are non-rotational media:
		# CF/MMC are always memory cards
		# USB can be memory stick or magnetic hdd or SSD, but stick is most likely
		# HDD can be magnetic hdd, SSD or even memory stick (if no hdd present) or a NAS
		PICON_PREFIXES = [
			"/media/cf/",
			"/media/mmc/",
			"/media/usb/",
			"/media/hdd/",
			"/usr/share/enigma2/",
			"/"
		]

		#: subfolders containing picons
		PICON_FOLDERS = ('owipicon', 'picon')

		def hasPicons(path):
			# stops at the first picon found instead of reading the whole folder
			try:
				with scandir(path) as entries:
					return any(entry.name.endswith((".png", ".svg")) for entry in entries)
			except OSError:
				return False

		for prefix in PICON_PREFIXES:
			if isdir(prefix):
				for folder in PICON_FOLDERS:
					current = f"{prefix}{folder}/"
					if isdir(current) and hasPicons(current):
						print(f"[OpenWebif] Current Picon Path : {current}")
						return current

		return None

	def refreshPiconPath(self):
		self._piconPath = self._getPiconPath()

	def onPartitionChange(self, why, part):
		self.refreshPiconPath()

	def _getAutoTimer(self):
		def _getATSearchtypes():
			try:
				from Plugins.Extensions.AutoTimer.AutoTimer import typeMap
				return typeMap
			except ImportError:
				return {}

		_hasAutoTimer = False
		_hasAutoTimerChange = False
		_hasAutoTimerTest = False
		try:
			from Plugins.Extensions.AutoTimer.AutoTimer import AutoTimer  # noqa: F401
			_hasAutoTimer = True
			try:
				from Plugins.Extensions.AutoTimer.AutoTimerResource import AutoTimerChangeResource  # noqa: F401
				_hasAutoTimerChange = True
			except ImportError:
				pass
			try:
				from Plugins.Extensions.AutoTimer.AutoTimerResource import AutoTimerTestResource  # noqa: F401
				_hasAutoTimerTest = True
			except ImportError:
				pass
		except ImportError:
			pass

		return _hasAutoTimer, _hasAutoTimerChange, _hasAutoTimerTest, _getATSearchtypes()

	@property
	def lcnSupport(self):
		return self._lcnSupport

	@property
	def lcd(self):
		return self._lcd

	@property
	def transcodingNew(self):
		return self._transcodingNew

	@property
	def transcoding(self):
		return self._transcoding

	@property
	def webTV(self):
		return self._webTV

	@property
	def live555Hls(self):
		return self._live555Hls

	@property
	def live555Rtsp(self):
		return self._live555Rtsp

	@property
	def piconPath(self):
		return self._piconPath

	@property
	def piconMode(self):
		return self._piconMode

	@property
	def hasAutoTimer(self):
		return self._hasAutoTimer

	@property
	def hasAutoTimerChange(self):
		return self._hasAutoTimerChange

	@property
	def hasAutoTimerTest(self):
		return self._hasAutoTimerTest

	@property
	def hasVPS(self):
		return self._hasVPS

	@property
	def hasSeries(self):
		return self._hasSeries

	@property
	def atSearchTypes(self):
		return self._atSearchTypes


globalVars = Globals()
