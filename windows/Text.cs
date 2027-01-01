// What the shell says before a page has told it its words (setting up, no connection). Afterwards everything comes from the page, in thirty languages.
using System.Collections.Generic;
using System.Globalization;

namespace Accanto {
  static class Text {
    static readonly Dictionary<string, string> De = new Dictionary<string, string> {
      ["Accanto {0} is installed. Replace it with {1}?"] = "Accanto {0} ist schon eingerichtet. Durch {1} ersetzen?",
      ["Set up Accanto on this computer?\n\nIt then appears in the start menu. “No” just starts it from here."] = "Accanto auf diesem Computer einrichten?\n\nDanach steht es im Startmenü. Mit „Nein“ startet es nur von hier.",
      ["That didn’t work: {0}"] = "Das hat nicht geklappt: {0}",
      ["Remove Accanto from this computer?"] = "Accanto von diesem Computer entfernen?",
      ["Also delete your key, contacts and messages on this computer?\n\nWithout a backup or another device they can’t be recovered."] = "Auch deinen Schlüssel, deine Kontakte und Nachrichten auf diesem Computer löschen?\n\nOhne Sicherung oder ein anderes Gerät sind sie dann weg.",
      ["Accanto needs the WebView2 component from Microsoft, which is missing here. Open the download page?"] = "Accanto braucht die Komponente WebView2 von Microsoft, die hier fehlt. Seite zum Herunterladen öffnen?",
      ["No connection. The first time, Accanto has to load once from the internet."] = "Keine Verbindung. Beim ersten Mal muss Accanto einmal aus dem Internet geladen werden.",
      ["Try again"] = "Noch einmal versuchen", ["Open"] = "Öffnen", ["Start with the computer"] = "Mit dem Computer starten", ["Quit"] = "Beenden",
    };
    public static string Say(string text, params object[] with) {
      string de; if (CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "de" && De.TryGetValue(text, out de)) text = de;
      return with.Length == 0 ? text : string.Format(text, with);
    }
  }
}
