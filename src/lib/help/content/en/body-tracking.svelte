<script lang="ts">
	import { Badge } from '$lib/components/ui/badge/index.js';
	import HelpShot from '$lib/components/help/HelpShot.svelte';
</script>

<h2>Weight</h2>
<p>
	Your weight goes up and down by a kilo or more within days, mostly water. Weigh yourself often,
	best in the morning, and look at the trend instead of a single number.
</p>

<HelpShot
	name="weight"
	alt="The Weight page with the latest weight, the projection, the target and the trend"
	marks={['add', 'trend', 'projected', 'target', 'range']}
>
	<li><strong>Plus.</strong> Logs a weigh-in.</li>
	<li><strong>Direction.</strong> Whether you're losing, gaining or steady, per week.</li>
	<li>
		<strong>Projected.</strong> Where your weight is heading if you go on like this.
	</li>
	<li>
		<strong>Target.</strong> Your target weight and date, and how far it is. In the apps you set
		them here, on the web with your <a href="/help/goals-maintenance">goals</a>.
	</li>
	<li>
		<strong>Range.</strong> How far back the chart goes. The thin line is what you weighed, the bold one
		the trend.
	</li>
</HelpShot>

<h2>Sleep</h2>
<p>Log a night on the <strong>Sleep</strong> page or from Today.</p>

<HelpShot
	name="sleep-log"
	alt="The form to log a night"
	marks={['date', 'duration', 'quality', 'times']}
>
	<li><strong>Date.</strong> The morning you woke up.</li>
	<li><strong>Duration.</strong> How long you slept.</li>
	<li><strong>Quality.</strong> How it felt, from 1 to 10.</li>
	<li>
		<strong>Bed and wake times.</strong> Switch it on to enter both times instead, and the duration is
		worked out for you. Insights that compare your meals with your bedtime need them.
	</li>
</HelpShot>

<h2>Supplements</h2>
<p>
	The <strong>Supplements</strong> page shows what's due today. You can show the same checklist on Today.
	Ticking one off also logs the nutrients it carries, if you gave it any.
</p>

<HelpShot
	name="supplements"
	alt="The supplement checklist of today"
	marks={['history', 'add', 'edit', 'check']}
>
	<li><strong>History.</strong> What you took on which day.</li>
	<li><strong>Plus.</strong> Adds a supplement.</li>
	<li><strong>Edit.</strong> Changes its dose, schedule or reminders.</li>
	<li><strong>Checkbox.</strong> Marks it as taken for today.</li>
</HelpShot>

<p>When you add a supplement, you choose the days it's due:</p>

<HelpShot
	name="supplement-schedule"
	alt="The schedule of a new supplement"
	marks={['repeats', 'every', 'next', 'time', 'reminders']}
>
	<li>
		<strong>Repeats.</strong> Counted in days, in weeks with the weekdays you pick, or in months with
		the days of the month you pick.
	</li>
	<li>
		<strong>Every.</strong> Every day, every third day, every second week, and so on. Above 1 you also
		choose when it starts.
	</li>
	<li><strong>Next dose.</strong> Sums the schedule up and tells you the next day it's due.</li>
	<li><strong>Time of day.</strong> Morning, noon or evening, to sort the checklist.</li>
	<li><strong>Reminders.</strong> One or more times at which you get a notification.</li>
</HelpShot>

<h2>Water, activity and notes</h2>
<p>
	Water, the calories you burned and a note belong to a day. You enter them in their sections on
	Today, or on the page of an earlier day. Your daily water goal is in Settings.
</p>

<h2>Fasting</h2>
<p>
	Start a fast on the <strong>Fasting</strong> page and it runs as a timer until you end it.
</p>

<HelpShot
	name="fasting"
	alt="A running fast with its timer, start and target"
	marks={['start', 'target', 'notification', 'history', 'end']}
>
	<li><strong>Started.</strong> Forgot to start the timer? Change the time here.</li>
	<li><strong>Target.</strong> How long you want to fast. You can change it while it runs.</li>
	<li>
		<strong>Notification.</strong> Keeps the running fast on your lock screen.
		<Badge variant="outline">Android</Badge>
	</li>
	<li><strong>History.</strong> Every fast you finished. Tap one to correct it.</li>
	<li><strong>End fast.</strong> Saves it to the history.</li>
</HelpShot>

<p>
	Ate nothing on purpose? Mark the day as a <strong>fasting day</strong>, so statistics count it as
	zero calories instead of as a day you forgot to log. Ending a fast does it for you.
</p>
