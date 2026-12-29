package org.accanto.link;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Versions as the releases on GitHub name them: “0.1.0.136”, the last number is the versionCode. */
public final class Release {
  private static final Pattern VERSION = Pattern.compile("\\d{1,4}\\.\\d{1,4}\\.\\d{1,4}\\.(\\d{1,8})");
  private Release() {}

  /** @param location where “releases/latest” redirects to. Returns the version, or null if something else is there */
  public static String at(String location, String home) {
    String start = home + "tag/v";
    if (location == null || !location.startsWith(start)) return null;
    String v = location.substring(start.length());
    return code(v) > 0 ? v : null;
  }
  /** 0: not a version */
  public static long code(String version) {
    Matcher m = VERSION.matcher(version == null ? "" : version);
    return m.matches() ? Long.parseLong(m.group(1)) : 0;
  }
}
