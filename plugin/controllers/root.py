##########################################################################
# OpenWebif: RootController
##########################################################################
# Copyright (C) 2011 - 2022 E2OpenPlugins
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


from os.path import exists

from twisted.web import proxy, resource, static
from Components.config import config

from .models.grab import GrabScreenshot
from .models.stream import getWebTVStreams
from .base import BaseController
from .web import WebController, ApiController
from .ajax import AjaxController
from .ipkg import IpkgController
from .AT import ATController
from .ER import ERController
from .BQE import BQEController
from .wol import WOLSetupController, WOLClientController
from .file import FileController
from .MultiBoot import MultiBootController
from .Scripts import ScriptsController
from .defaults import getOpenwebifPackageVersion, getPublicPath, VIEWS_PATH, setMobile, globalVars
from .utilities import toBinary


class CachedFile(static.File):
	def render(self, request):
		request.setHeader("Cache-Control", "public, max-age=86400")
		return static.File.render(self, request)


class PiconController(resource.Resource):
	"""
	Serves picons from the current picon path, which can change when a device is mounted
	"""

	def __init__(self):
		resource.Resource.__init__(self)
		self.piconPath = None
		self.piconFile = None

	def getChild(self, path, request):
		piconPath = globalVars.piconPath
		if not piconPath:
			return resource.NoResource()
		if piconPath != self.piconPath:
			self.piconPath = piconPath
			self.piconFile = static.File(toBinary(piconPath))
		return self.piconFile.getChildWithDefault(path, request)

	def render(self, request):
		return resource.NoResource().render(request)


class RootController(BaseController):
	"""
	Root Web Controller
	"""

	def __init__(self, session, path=""):
		BaseController.__init__(self, path=path, session=session)

		self.putChild2("web", WebController(session))
		self.putGZChild("api", ApiController(session))
		self.putGZChild("ajax", AjaxController(session))
		self.putChild2("file", FileController())
		self.putChild2("grab", GrabScreenshot(session))
		self.putChild2('hardware', static.File(toBinary("/usr/share/enigma2/hardware")))
		for static_val in ('js', 'css', 'static', 'images', 'fonts'):
			self.putChild2(static_val, CachedFile(toBinary(getPublicPath(static_val))))
		for static_val in ('modern', 'themes', 'webtv', 'vxg'):
			if exists(getPublicPath(static_val)):
				self.putChild2(static_val, CachedFile(toBinary(getPublicPath(static_val))))

		if exists('/usr/bin/shellinaboxd'):
			self.putChild2("terminal", proxy.ReverseProxyResource('127.0.0.1', 4200, b'/'))
		self.putGZChild("ipkg", IpkgController(session))
		self.putChild2("autotimer", ATController(session))
		self.putChild2("epgrefresh", ERController(session))
		self.putChild2("bouqueteditor", BQEController(session))
		self.putChild2("multiboot", MultiBootController(session))
		self.putChild2("scripts", ScriptsController())
		self.putChild2("wol", WOLClientController())
		self.putChild2("wolsetup", WOLSetupController(session))
		self.putChild2("picon", PiconController())
		try:
			from Plugins.Extensions.OpenWebif.controllers.NET import NetController
			self.putChild2("net", NetController(session))
		except:  # nosec # noqa: E722
			pass

	# this function will be called before a page is loaded
	def prePageLoad(self, request):
		# we set withMainTemplate here so it's a default for every page
		self.withMainTemplate = True

	# the "pages functions" must be called P_pagename
	# example http://boxip/index => P_index
	def P_index(self, request):
		if not config.OpenWebif.webcache.responsive_enabled.value:
			setMobile()
			if exists(f"{VIEWS_PATH}/responsive"):
				uagent = request.getHeader('User-Agent') or ""
				uagent = uagent.lower()
				if uagent.find("iphone") != -1 or uagent.find("ipod") != -1 or uagent.find("blackberry") != -1 or uagent.find("mobile") != -1:
					setMobile(True)
		return {}

	def P_watch(self, request):
		if not globalVars.webTV:
			return None
		self.withMainTemplate = False
		request.setHeader("Cache-Control", "no-store")
		streams = getWebTVStreams(request)
		if streams["live555_hls_base"] or request.isSecure():
			streams["auth"] = ""
		if request.isSecure():
			streams["live555_hls_base"] = ""
		return {**streams, "version": getOpenwebifPackageVersion()}
