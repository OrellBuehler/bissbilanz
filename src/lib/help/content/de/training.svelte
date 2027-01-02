<script lang="ts">
	import HelpShot from '$lib/components/help/HelpShot.svelte';
</script>

<h2>Einschalten</h2>
<p>
	Training ist freiwillig und zuerst ausgeschaltet. Die App bleibt, wie sie ist, bis du unter
	<strong>Einstellungen → Training</strong> die Option
	<strong>Workouts und Ausdauer erfassen</strong> einschaltest. Danach findest du den Bereich auf
	allen deinen Geräten unter <strong>Mehr</strong>. Du kannst ihm einen eigenen Tab geben, für jedes
	Gerät einzeln, und auf Heute eine Karte mit den Workouts des Tages zeigen, die du unter
	<strong>Dashboard-Layout</strong> wie die anderen anordnest. Schaltest du ihn wieder aus, verschwindet
	alles, und was du erfasst hast, bleibt gespeichert.
</p>

<HelpShot
	name="training"
	alt="Die Seite Training mit den Knöpfen zum Starten und Erfassen und den letzten Workouts"
	marks={['start', 'cardio', 'past', 'exercises', 'history']}
>
	<li><strong>Workout starten.</strong> Beginnt ein leeres oder wiederholt eines der letzten.</li>
	<li>
		<strong>Ausdauer erfassen.</strong> Trägt einen Lauf, eine Velotour oder einen Spaziergang ein.
	</li>
	<li>
		<strong>Workout nachtragen.</strong> Für ein Workout, das du beim Training nicht erfasst hast.
	</li>
	<li><strong>Übungen.</strong> Die Liste der Übungen mit ihren Muskeln und einer Anleitung.</li>
	<li>
		<strong>Ein Workout.</strong> Öffnet es, um es anzusehen, zu korrigieren oder nochmals zu machen.
	</li>
</HelpShot>

<h2>Ein Krafttraining</h2>
<p>
	<strong>Workout starten</strong> beginnt ein leeres Workout oder wiederholt eines der letzten. Du
	siehst immer einen Satz, mit Gewicht und Wiederholungen vom letzten Mal: Ändere, was anders ist,
	tippe auf <strong>Fertig</strong>, und die Pause läuft. Bei Übungen auf Zeit, etwa einem
	Unterarmstütz, läuft stattdessen ein Timer, wo nötig für eine Seite nach der anderen. Sätze und
	Aufwärmsätze kannst du jederzeit hinzufügen. Tippe auf den Namen der Übung, um die Pause zwischen
	den Sätzen, den Gewichtsschritt oder die Notiz zu ändern; das nächste Workout mit ihr beginnt
	damit.
	<strong>Alle Übungen</strong> zeigt das ganze Workout: Dort verschiebst, tauschst, überspringst oder
	entfernst du eine Übung oder verbindest sie mit der nächsten zu einem Supersatz. Das Ende einer Pause
	hörst du, solange das Workout auf dem Bildschirm ist; sonst können dich die Apps für iPhone und Android
	benachrichtigen.
</p>

<HelpShot
	name="workout"
	alt="Ein laufendes Workout mit dem Gewicht, den Wiederholungen und der Pausenuhr"
	marks={['menu', 'exercise', 'values', 'last', 'add', 'rest', 'done']}
>
	<li>
		<strong>Drei Punkte.</strong> Alle Übungen, einen Satz überspringen und das Workout beenden.
	</li>
	<li>
		<strong>Übung.</strong> Tippe auf den Namen, um die Pause, den Gewichtsschritt oder die Notiz zu ändern.
	</li>
	<li>
		<strong>Gewicht und Wiederholungen.</strong> Vorausgefüllt vom letzten Mal. Tippe auf eine Zahl, um
		sie einzugeben.
	</li>
	<li><strong>Letztes Mal.</strong> Was du im letzten Workout mit dieser Übung gemacht hast.</li>
	<li>
		<strong>Satz hinzufügen.</strong> Ein weiterer Satz oder ein Aufwärmsatz, der nicht zählt.
	</li>
	<li><strong>Pause.</strong> Kürze sie, verlängere sie oder überspringe sie.</li>
	<li><strong>Fertig.</strong> Speichert den Satz und startet die Pause.</li>
</HelpShot>

<p>
	Nach dem letzten Satz einer Übung fragt Bissbilanz, wie viele Wiederholungen noch gegangen wären.
	In den Einstellungen kannst du die Frage nach jedem Satz oder nie stellen lassen und die Antwort
	als RPE anzeigen. Antworten musst du nicht.
</p>
<p>
	Jede Eingabe wird sofort auf dem Gerät gespeichert, eine geschlossene App oder eine fehlende
	Verbindung kostet dich also nichts. Vergisst du das Beenden, fragt Bissbilanz nach zwei Stunden
	ohne Satz nach und beendet das Workout nach einem Tag mit dem letzten Satz.
</p>

<h2>Ausdauer</h2>
<p>
	Unter <strong>Ausdauer erfassen</strong> gibst du die Aktivität und die Minuten an, auf Wunsch auch
	die Distanz und wie anstrengend es war. Daraus ergeben sich deine leichten, mittleren und harten Minuten.
	Mit einem erfassten Körpergewicht siehst du zudem eine Schätzung der Kalorien über dem Ruheumsatz. Kalorien
	aus Workouts ändern dein Kalorienziel für den Tag nicht.
</p>

<h2>Übungen</h2>
<p>
	Die Liste enthält über 200 Übungen, jede mit Hauptmuskeln, helfenden Muskeln und einer kurzen
	Anleitung. Du kannst sie durchsuchen oder nach Gerät und Muskel filtern. Fehlt eine, legst du sie
	mit
	<strong>Neue Übung</strong> selbst an. Eine eigene Übung, die du nicht mehr brauchst, kannst du aus
	der Liste entfernen; damit erfasste Workouts bleiben, wie sie sind.
</p>

<h2>Ein Workout korrigieren</h2>
<p>
	Öffne ein Workout aus dem Verlauf, um Sätze, Zeiten und Notizen zu ändern, eine Übung hinzuzufügen
	oder zu entfernen, es nochmals zu machen oder es zu löschen. Ein Workout, das du gar nicht erfasst
	hast, gibst du mit <strong>Workout nachtragen</strong> ein: Wähle Beginn und Ende und füge dann die
	Übungen hinzu. Ihre Sätze sind die vom letzten Mal, du änderst also nur, was anders war.
</p>
