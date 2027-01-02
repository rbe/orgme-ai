// The page has German and English (ADR-0026 decision 10 of rbe/orgme).
// The reader switches the language, and the browser keeps the choice.

export type Language = "de" | "en";

export const LANGUAGES: readonly Language[] = ["de", "en"];

const STORAGE_KEY = "orgme-ai.language";

const TEXTS = {
  en: {
    language: "Language",
    title: "AI",
    intro:
      "Set the AI once. OrgMe and each app then ask it through the AI service. Only this service holds the keys.",
    loading: "Loading the AI settings.",
    reload: "Load again",
    localTitle: "Local AI",
    localIntro:
      "A model server on this machine, such as Ollama or oMLX. No question leaves the machine.",
    cloudTitle: "Cloud AI",
    cloudIntro:
      "A provider on the internet. An app uses it only when its switch below is on, and only when you start the request.",
    notSet: "not set up",
    isSet: "{model} at {host}",
    provider: "Provider",
    provider_none: "None",
    provider_ollama: "Ollama",
    provider_anthropic: "Anthropic",
    "provider_openai-compat": "Server with the OpenAI API",
    localCompatHint: "For example oMLX, LM Studio, or llama.cpp.",
    address: "Address",
    addressLocalHint: "Type the address as on this machine, such as {address}.",
    model: "Model",
    modelHint: "Load the list and choose a model, or type its name.",
    chooseModel: "Choose a model",
    loadModels: "Load models",
    loadModelsFrom: "Load models from {host}",
    loadingModels: "Loading the models.",
    modelCount: "{count} models found.",
    oneModel: "1 model found.",
    noModels: "The provider has no model. Load a model there first.",
    key: "Key",
    keyOptional: "Key (only if the server needs one)",
    keyStored: "A key is stored. Leave the field empty to keep it.",
    removeKey: "Remove the stored key",
    keyOfOther:
      "The stored key belongs to {host}. Type a key for the new provider or address, or go on without a key. That deletes the stored key.",
    withoutKey: "Go on without a key",
    removeProviderHint: "Without a provider, the stored key of {host} is deleted too.",
    removeProvider: "Remove the provider and its key",
    savesItself:
      "Each change is saved by itself: a choice at once, and a text when you leave the field.",
    incomplete: "Not saved yet. Still missing: {fields}.",
    saveAgain: "Save again",
    saving: "Saving.",
    saved: "Saved.",
    test: "Send a test question",
    testTo: "Send a test question to {host}",
    testing: "Waiting for the answer. A local model can need a minute to start.",
    testWorks: "It works. {model} answered: {answer}",
    testEmpty: "It works. {model} answered without a text.",
    saveFirst: "The test is possible when your changes are saved.",
    appsTitle: "Which app may use the cloud AI",
    appsIntro:
      "Every switch starts off. An app with its switch off uses the local AI only. If its AI fails, the app gets an error and never the other AI.",
    appsTools:
      "This is not the switch for the tools of an app in OrgMe. That one lets the assistant of OrgMe read the data of the app. This one lets the app send its own questions to the cloud.",
    appsNoCloud: "No cloud AI is set up, so a switch cannot be turned on.",
    appCloud: "{app} may use the cloud AI",
    appLocal: "uses the local AI",
    appExternal: "asks {host}",
    appNone: "has no AI",
    code_unreachable: "{host} does not answer. Check that it runs and that the address is right.",
    "code_rejected-key": "{host} refused the key.",
    "code_not-found": "{host} does not have this model or this address.",
    "code_rate-limited": "{host} takes no more requests now. Try again later.",
    "code_provider-error": "{host} answered with an error. Try another model.",
    "code_not-set-up": "No AI is set up. Set a provider first.",
    "code_address-wrong":
      "This is not an address of a provider. It starts with http:// or https:// and has only a host and a path.",
    "code_address-not-local": "{host} is not on this machine. Set it as the cloud AI.",
    "code_address-not-cloud": "{host} is on this machine. Set it as the local AI.",
    "code_key-wrong": "The key holds a character that no key has. Copy it again.",
    "code_key-missing": "Anthropic needs a key.",
    "code_key-needs-https": "A key goes to another machine only over https. Change the address.",
    "code_model-missing": "Type or choose a model.",
    "code_model-not-local":
      "Ollama sends this model to its cloud, so it is no local AI. Choose a model without cloud in its name.",
    "code_settings-file":
      "The AI service cannot read or write settings.json in its settings folder. Correct the file or delete it.",
    toolsTitle: "Tools for the assistant",
    toolsIntro:
      "With a tool, the AI can do more than answer: read a web page, search the web, or remember something. Every switch starts off. Before a tool sends something to the internet or to your own server, OrgMe shows you what it sends and waits for your yes.",
    toolSwitch: "{app} may use {source}",
    webFetchTitle: "Web Fetch",
    webFetchIntro: "Reads one public web page and gives its text to the AI.",
    braveIntro: "Searches the web. Your words go to {host}. You need your own key from Brave.",
    braveKey: "Key of Brave Search",
    braveNeedsKey: "Type a key first. Then you can turn on the switch.",
    memoryTitle: "Memory",
    memoryIntro:
      "Keeps notes from your conversations as text files in the folder OrgMe/agent-memory of your home folder. You can read, change, and delete them there. When the AI changes or deletes a note, its last text stays in the folder .previous. OrgMe does not ask before it writes a note. When an app uses the cloud AI, the notes that the AI reads go there too.",
    memoryNoFolder: "This copy of the AI service has no folder for the notes.",
    addServerTitle: "Add your own MCP server",
    serverName: "Short name",
    serverNameHint: "Such as notes. The name of each tool starts with it.",
    serverAddressHint: "The web address of the server, such as https://example.org/mcp.",
    serverAddressMissing: "Type the web address of the server.",
    addServer: "Add the server",
    serverAdded: "{name} is added. Load its tools now.",
    loadTools: "Load the tools from {host}",
    loadingTools: "Loading the tools.",
    toolsLoaded: "The tools are loaded.",
    loadToolsFirst: "Load the tools first. Then you can turn on the switch.",
    serverNoTools: "The server has no tool.",
    serverOneTool: "1 tool",
    serverToolCount: "{count} tools",
    kind_read: "reads",
    kind_write: "writes",
    kind_delete: "can change or delete",
    removeServer: "Remove {name}",
    removeServerAndKey: "Remove {name} and its key",
    "code_name-wrong":
      "The name has 1 to 15 small letters and digits and starts with a letter. It is not web, brave, or memory.",
    "code_name-taken": "Another server has this name. Choose another one.",
    "code_too-many-tools":
      "An app gets at most 30 tools. Turn off another switch of this app first.",
    "tool_not-found": "{host} does not have this address.",
    "tool_provider-error":
      "{host} did not answer as an MCP server. Check the address and, if the server needs one, the key.",
    "tool_address-wrong":
      "This is not the address of a server. It starts with http:// or https:// and has no user name, no password, and nothing after a ? or a #.",
    "tool_settings-file":
      "The AI service cannot read or write tools.json in its settings folder. Correct the file or delete it.",
    signOut: "Sign out",
    signInEnded: "Your sign-in ended. What is not saved yet stays in this window.",
    signInAgain: "Sign in in a new tab",
    afterSignIn: "After that, save or load here again.",
    "code_signed-out": "You are not signed in.",
    "code_login-service-silent":
      "The login service does not answer. “make run” in the folder of the AI service starts it.",
    noAnswer: "The AI service does not answer. Check that its container runs.",
    errorStatus: "The AI service answered with status {status}.",
  },
  de: {
    language: "Sprache",
    title: "KI",
    intro:
      "Stellen Sie die KI einmal ein. OrgMe und jede App fragen sie dann über den KI-Dienst. Nur dieser Dienst hat die Schlüssel.",
    loading: "Die KI-Einstellungen werden geladen.",
    reload: "Neu laden",
    localTitle: "Lokale KI",
    localIntro:
      "Ein Modell-Server auf diesem Rechner, zum Beispiel Ollama oder oMLX. Keine Frage verlässt den Rechner.",
    cloudTitle: "Cloud-KI",
    cloudIntro:
      "Ein Anbieter im Internet. Eine App nutzt ihn nur, wenn ihr Schalter unten an ist und wenn Sie die Anfrage starten.",
    notSet: "nicht eingerichtet",
    isSet: "{model} bei {host}",
    provider: "Anbieter",
    provider_none: "Keiner",
    provider_ollama: "Ollama",
    provider_anthropic: "Anthropic",
    "provider_openai-compat": "Server mit der OpenAI-API",
    localCompatHint: "Zum Beispiel oMLX, LM Studio oder llama.cpp.",
    address: "Adresse",
    addressLocalHint: "Geben Sie die Adresse wie auf diesem Rechner ein, zum Beispiel {address}.",
    model: "Modell",
    modelHint: "Laden Sie die Liste und wählen Sie ein Modell, oder geben Sie den Namen ein.",
    chooseModel: "Modell wählen",
    loadModels: "Modelle laden",
    loadModelsFrom: "Modelle von {host} laden",
    loadingModels: "Die Modelle werden geladen.",
    modelCount: "{count} Modelle gefunden.",
    oneModel: "1 Modell gefunden.",
    noModels: "Der Anbieter hat kein Modell. Laden Sie dort zuerst ein Modell.",
    key: "Schlüssel",
    keyOptional: "Schlüssel (nur wenn der Server einen braucht)",
    keyStored: "Ein Schlüssel ist gespeichert. Lassen Sie das Feld leer, um ihn zu behalten.",
    removeKey: "Gespeicherten Schlüssel entfernen",
    keyOfOther:
      "Der gespeicherte Schlüssel gehört zu {host}. Geben Sie einen Schlüssel für den neuen Anbieter oder die neue Adresse ein, oder fahren Sie ohne Schlüssel fort. Das löscht den gespeicherten Schlüssel.",
    withoutKey: "Ohne Schlüssel fortfahren",
    removeProviderHint: "Ohne Anbieter wird auch der gespeicherte Schlüssel von {host} gelöscht.",
    removeProvider: "Anbieter und Schlüssel entfernen",
    savesItself:
      "Jede Änderung wird von selbst gespeichert: eine Auswahl sofort, ein Text beim Verlassen des Feldes.",
    incomplete: "Noch nicht gespeichert. Es fehlt noch: {fields}.",
    saveAgain: "Erneut speichern",
    saving: "Wird gespeichert.",
    saved: "Gespeichert.",
    test: "Testfrage senden",
    testTo: "Testfrage an {host} senden",
    testing: "Warten auf die Antwort. Ein lokales Modell braucht zum Starten bis zu einer Minute.",
    testWorks: "Es funktioniert. {model} antwortet: {answer}",
    testEmpty: "Es funktioniert. {model} antwortet ohne Text.",
    saveFirst: "Der Test ist möglich, wenn Ihre Änderungen gespeichert sind.",
    appsTitle: "Welche App die Cloud-KI nutzen darf",
    appsIntro:
      "Am Anfang sind alle Schalter aus. Eine App, deren Schalter aus ist, nutzt nur die lokale KI. Wenn ihre KI ausfällt, bekommt die App einen Fehler und nie die andere KI.",
    appsTools:
      "Das ist nicht der Schalter „Werkzeuge von …“ in OrgMe. Mit jenem Schalter darf der Assistent von OrgMe die Daten der App lesen. Mit diesem Schalter darf die App ihre eigenen Fragen an die Cloud senden.",
    appsNoCloud:
      "Es ist keine Cloud-KI eingerichtet. Deshalb lässt sich kein Schalter einschalten.",
    appCloud: "{app} darf die Cloud-KI nutzen",
    appLocal: "nutzt die lokale KI",
    appExternal: "fragt {host}",
    appNone: "hat keine KI",
    code_unreachable: "{host} antwortet nicht. Prüfen Sie, ob er läuft und ob die Adresse stimmt.",
    "code_rejected-key": "{host} hat den Schlüssel abgelehnt.",
    "code_not-found": "{host} kennt dieses Modell oder diese Adresse nicht.",
    "code_rate-limited":
      "{host} nimmt jetzt keine Anfragen mehr an. Versuchen Sie es später erneut.",
    "code_provider-error":
      "{host} hat mit einem Fehler geantwortet. Versuchen Sie ein anderes Modell.",
    "code_not-set-up": "Es ist keine KI eingerichtet. Richten Sie zuerst einen Anbieter ein.",
    "code_address-wrong":
      "Das ist keine Adresse eines Anbieters. Sie beginnt mit http:// oder https:// und hat nur einen Host und einen Pfad.",
    "code_address-not-local":
      "{host} ist nicht auf diesem Rechner. Tragen Sie ihn als Cloud-KI ein.",
    "code_address-not-cloud": "{host} ist auf diesem Rechner. Tragen Sie ihn als lokale KI ein.",
    "code_key-wrong":
      "Der Schlüssel enthält ein Zeichen, das kein Schlüssel hat. Kopieren Sie ihn neu.",
    "code_key-missing": "Anthropic braucht einen Schlüssel.",
    "code_key-needs-https":
      "Ein Schlüssel geht nur über https an einen anderen Rechner. Ändern Sie die Adresse.",
    "code_model-missing": "Geben Sie ein Modell ein oder wählen Sie eines.",
    "code_model-not-local":
      "Ollama schickt dieses Modell an seine Cloud, also ist es keine lokale KI. Wählen Sie ein Modell ohne cloud im Namen.",
    "code_settings-file":
      "Der KI-Dienst kann settings.json in seinem Ordner nicht lesen oder schreiben. Korrigieren oder löschen Sie die Datei.",
    toolsTitle: "Werkzeuge für den Assistenten",
    toolsIntro:
      "Mit einem Werkzeug kann die KI mehr als antworten: eine Webseite lesen, im Web suchen oder sich etwas merken. Am Anfang sind alle Schalter aus. Bevor ein Werkzeug etwas ins Internet oder an Ihren eigenen Server sendet, zeigt OrgMe Ihnen, was es sendet, und wartet auf Ihr Ja.",
    toolSwitch: "{app} darf „{source}“ nutzen",
    webFetchTitle: "Webseite lesen",
    webFetchIntro: "Liest eine öffentliche Webseite und gibt ihren Text an die KI.",
    braveIntro:
      "Sucht im Web. Ihre Wörter gehen an {host}. Sie brauchen einen eigenen Schlüssel von Brave.",
    braveKey: "Schlüssel von Brave Search",
    braveNeedsKey:
      "Geben Sie zuerst einen Schlüssel ein. Dann können Sie den Schalter einschalten.",
    memoryTitle: "Gedächtnis",
    memoryIntro:
      "Hebt Notizen aus Ihren Gesprächen als Textdateien im Ordner OrgMe/agent-memory Ihres Benutzerordners auf. Dort können Sie sie lesen, ändern und löschen. Wenn die KI eine Notiz ändert oder löscht, bleibt ihr letzter Text im Ordner .previous. OrgMe fragt nicht, bevor es eine Notiz schreibt. Wenn eine App die Cloud-KI nutzt, gehen auch die Notizen dorthin, die die KI liest.",
    memoryNoFolder: "Diese Kopie des KI-Dienstes hat keinen Ordner für die Notizen.",
    addServerTitle: "Eigenen MCP-Server hinzufügen",
    serverName: "Kurzer Name",
    serverNameHint: "Zum Beispiel notizen. Der Name jedes Werkzeugs beginnt damit.",
    serverAddressHint: "Die Webadresse des Servers, zum Beispiel https://example.org/mcp.",
    serverAddressMissing: "Geben Sie die Webadresse des Servers ein.",
    addServer: "Server hinzufügen",
    serverAdded: "{name} ist hinzugefügt. Laden Sie jetzt seine Werkzeuge.",
    loadTools: "Werkzeuge von {host} laden",
    loadingTools: "Die Werkzeuge werden geladen.",
    toolsLoaded: "Die Werkzeuge sind geladen.",
    loadToolsFirst: "Laden Sie zuerst die Werkzeuge. Dann können Sie den Schalter einschalten.",
    serverNoTools: "Der Server hat kein Werkzeug.",
    serverOneTool: "1 Werkzeug",
    serverToolCount: "{count} Werkzeuge",
    kind_read: "liest",
    kind_write: "schreibt",
    kind_delete: "kann ändern oder löschen",
    removeServer: "{name} entfernen",
    removeServerAndKey: "{name} und den Schlüssel entfernen",
    "code_name-wrong":
      "Der Name hat 1 bis 15 kleine Buchstaben ohne Umlaute und Ziffern und beginnt mit einem Buchstaben. Er ist nicht web, brave oder memory.",
    "code_name-taken": "Ein anderer Server hat diesen Namen. Wählen Sie einen anderen.",
    "code_too-many-tools":
      "Eine App bekommt höchstens 30 Werkzeuge. Schalten Sie zuerst einen anderen Schalter dieser App aus.",
    "tool_not-found": "{host} kennt diese Adresse nicht.",
    "tool_provider-error":
      "{host} hat nicht wie ein MCP-Server geantwortet. Prüfen Sie die Adresse und, wenn der Server einen braucht, den Schlüssel.",
    "tool_address-wrong":
      "Das ist keine Adresse eines Servers. Sie beginnt mit http:// oder https:// und hat keinen Benutzernamen, kein Passwort und nichts nach einem ? oder #.",
    "tool_settings-file":
      "Der KI-Dienst kann tools.json in seinem Ordner nicht lesen oder schreiben. Korrigieren oder löschen Sie die Datei.",
    signOut: "Abmelden",
    signInEnded:
      "Ihre Anmeldung ist beendet. Was noch nicht gespeichert ist, bleibt in diesem Fenster.",
    signInAgain: "In einem neuen Tab anmelden",
    afterSignIn: "Danach hier noch einmal speichern oder laden.",
    "code_signed-out": "Sie sind nicht angemeldet.",
    "code_login-service-silent":
      "Der Anmeldedienst antwortet nicht. „make run“ im Ordner des KI-Dienstes startet ihn.",
    noAnswer: "Der KI-Dienst antwortet nicht. Prüfen Sie, ob sein Container läuft.",
    errorStatus: "Der KI-Dienst antwortet mit Status {status}.",
  },
} as const;

export type TextKey = keyof (typeof TEXTS)["en"];
export type Translate = (key: TextKey, values?: Record<string, string | number>) => string;

export function translator(language: Language): Translate {
  const texts = TEXTS[language];
  return (key, values = {}) =>
    texts[key].replace(/\{(\w+)\}/g, (match, name: string) =>
      name in values ? String(values[name]) : match,
    );
}

export function isTextKey(key: string): key is TextKey {
  return Object.hasOwn(TEXTS.en, key);
}

export function initialLanguage(): Language {
  const stored = window.localStorage.getItem(STORAGE_KEY);
  if (stored === "de" || stored === "en") return stored;
  return window.navigator.language.toLowerCase().startsWith("de") ? "de" : "en";
}

export function rememberLanguage(language: Language): void {
  window.localStorage.setItem(STORAGE_KEY, language);
}

/** The keys that only one language has. A test checks that there are none. */
export function missingKeys(): string[] {
  const en = Object.keys(TEXTS.en);
  const de = Object.keys(TEXTS.de);
  return [...en.filter((key) => !de.includes(key)), ...de.filter((key) => !en.includes(key))];
}
