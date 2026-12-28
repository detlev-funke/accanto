package org.accanto.link;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Fassungen, wie die Releases auf GitHub sie nennen: „0.1.0.136“, die letzte Zahl ist der versionCode. */
public final class Release {
  private static final Pattern VERSION = Pattern.compile("\\d{1,4}\\.\\d{1,4}\\.\\d{1,4}\\.(\\d{1,8})");
  private Release() {}

  /** @param location wohin „releases/latest“ weiterleitet. Liefert die Fassung oder null, wenn dort etwas anderes steht */
  public static String at(String location, String home) {
    String start = home + "tag/v";
    if (location == null || !location.startsWith(start)) return null;
    String v = location.substring(start.length());
    return code(v) > 0 ? v : null;
  }
  /** 0: keine Fassung */
  public static long code(String version) {
    Matcher m = VERSION.matcher(version == null ? "" : version);
    return m.matches() ? Long.parseLong(m.group(1)) : 0;
  }
}
