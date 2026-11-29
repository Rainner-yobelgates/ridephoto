<script setup lang="ts">
import { galleryLocation } from '~/utils/gallery'
import { categoryLabels, prettyDate, slotLabels, type RideSession } from '~/utils/ridephoto'

defineProps<{ items: RideSession[]; gallery?: boolean }>()
</script>

<template>
  <ul class="session-list">
    <li v-for="session in items" :key="session.id" class="session-row">
      <div>
        <component :is="gallery ? 'h4' : 'h3'">{{ gallery ? session.event?.name ?? session.spot?.name ?? `Sesi ${slotLabels[session.slot].toLowerCase()}` : session.zone.name }}</component>
        <p>
          <time :datetime="session.date">{{ prettyDate(session.date) }}</time>
          <span v-if="session.spot && (!gallery || session.event)"> · {{ session.spot.name }}</span>
          <span v-if="session.event && !gallery"> · {{ session.event.name }}</span>
          <span v-else-if="session.eventId && !session.event"> · Acara resmi</span>
        </p>
      </div>
      <div class="session-gallery-actions">
        <span class="status-tag">{{ slotLabels[session.slot] }} · {{ categoryLabels[session.category] }}</span>
        <NuxtLink
          v-if="gallery" class="button button-outline"
          :to="galleryLocation({ zoneId: session.zoneId, date: session.date.slice(0, 10), sessionId: session.id })"
        >Lihat galeri sesi</NuxtLink>
      </div>
    </li>
  </ul>
</template>
