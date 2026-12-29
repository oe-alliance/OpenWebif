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


import json
from os.path import exists

from twisted.web import proxy, resource, static
from Components.config import config

from .models.grab import GrabScreenshot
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
from . import i18n
from .defaults import OPENWEBIFPACKAGEVERSION, getPublicPath, VIEWS_PATH, setMobile, globalVars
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

	def P_autotimers(self, request):
		if not globalVars.hasAutoTimer:
			return None
		self.withMainTemplate = False
		request.setHeader("Cache-Control", "no-store")
		keys = (
			'all', 'after_event', 'bouquets', 'cancel', 'channels', 'close', 'delete',
			'error', 'loading', 'name', 'reload', 'save', 'search',
			'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
			'at_list', 'at_enabled', 'at_text_match', 'at_search_type', 'at_partial_match',
			'at_exact_match', 'at_start_match', 'at_end_match', 'at_description_match',
			'at_shortdesc_match', 'at_title_shortdesc_match', 'at_full_match',
			'at_favoritedesc_match', 'at_regex_match', 'at_search_strictness',
			'at_case_sensitive', 'at_case_insensitive', 'at_timer_type', 'at_record', 'at_zap',
			'at_override_alt', 'at_timespan', 'at_timespan_begin', 'at_timespan_end',
			'at_datespan', 'at_datespan_from', 'at_datespan_to', 'at_timer_offset',
			'at_timer_offset_before', 'at_timer_offset_after', 'at_max_duration',
			'at_after_event_standard', 'at_after_event_auto', 'at_after_event_nothing',
			'at_after_event_standby', 'at_after_event_deepstandby', 'at_event_timespan',
			'at_event_timespan_begin', 'at_event_timespan_end', 'at_max_counter', 'at_never',
			'at_monthly', 'at_weekly_sun', 'at_weekly_mon', 'at_reset_count', 'at_avoid_dup',
			'at_avoid_dup_no', 'at_avoid_dup_same_service', 'at_avoid_dup_any_service',
			'at_avoid_dup_any_service_rec', 'at_location', 'at_tags', 'at_select_tags',
			'at_filter', 'at_filter_include', 'at_filter_exclude', 'at_filter_title',
			'at_filter_short_desc', 'at_filter_desc', 'at_filter_day', 'at_filter_weekend',
			'at_filter_weekday', 'at_del', 'at_save', 'at_process', 'at_simulate',
			'at_delete_autotimer_question', 'at_label_series', 'at_new', 'at_name_hint',
			'at_text_hint', 'at_add_filters', 'at_remove_filter', 'at_preview', 'at_no_matches',
			'at_in_minutes', 'at_active', 'at_paused', 'at_search_section',
			'at_channels_section', 'at_recording_section', 'at_advanced_section',
			'at_all_channels', 'at_all_defaults', 'at_custom_folder', 'at_record_and_zap',
			'at_choose_channels', 'at_discard', 'at_duplicate', 'at_unsaved', 'at_saved_state',
			'at_discard_confirm', 'at_backup_export', 'at_backup_restore', 'at_restore_confirm',
			'at_classic_view', 'at_more_actions', 'at_no_autotimers', 'at_no_results',
			'at_save_first', 'at_filters_empty', 'at_new_tag_hint', 'at_apply',
			'at_vps', 'at_vps_safe', 'at_filters',
			'ats_auto_timer_settings', 'ats_autopoll', 'ats_interval', 'ats_maxdaysinfuture',
			'ats_try_guessing', 'ats_fastscan', 'ats_show_in_extensionsmenu',
			'ats_disabled_on_conflict', 'ats_addsimilar_on_conflict', 'ats_notifconflict',
			'ats_notifsimilar', 'ats_add_autotimer_to_tags', 'ats_add_name_to_tags',
			'ats_refresh', 'ats_refresh_none', 'ats_refresh_auto', 'ats_refresh_all',
			'ats_editor', 'ats_editor_plain', 'ats_editor_wizard',
		)
		strings = {k: i18n.tstrings[k] for k in keys if k in i18n.tstrings}
		search_types = list(globalVars.atSearchTypes.keys()) if globalVars.atSearchTypes else []
		if config.OpenWebif.autotimer_regex_searchtype.value and "regex" not in search_types:
			search_types.append("regex")
		caps = {
			"hasVPS": bool(globalVars.hasVPS),
			"hasSeriesPlugin": bool(globalVars.hasSeries),
			"hasTest": bool(globalVars.hasAutoTimerTest),
			"hasChange": bool(globalVars.hasAutoTimerChange),
			"showIptv": bool(config.OpenWebif.webcache.showiptvchannelsinselection.value),
			"searchTypes": search_types,
		}
		i18n_json = json.dumps(strings, ensure_ascii=False).replace("<", "\\u003c")
		config_json = json.dumps(caps, ensure_ascii=False).replace("<", "\\u003c")
		return {"version": OPENWEBIFPACKAGEVERSION, "i18n_json": i18n_json, "config_json": config_json}
