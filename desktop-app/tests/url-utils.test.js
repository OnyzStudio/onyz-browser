'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const {
  SEARCH_ENGINES,
  isInternalUrl,
  normalizeInternal,
  getInternalTitle,
  resolveInput,
  getHostname,
  isLocalHost,
  isSafeExternalUrl,
} = require('../url-utils')

test('isInternalUrl & normalizeInternal', () => {
  assert.equal(isInternalUrl('onyz://newtab'), true)
  assert.equal(isInternalUrl('https://example.com'), false)
  assert.equal(normalizeInternal('onyz://SETTINGS/'), 'onyz://settings')
  assert.equal(normalizeInternal('onyz://about'), 'onyz://version')
  assert.equal(normalizeInternal('onyz://shields'), 'onyz://settings')
  assert.equal(normalizeInternal('about:blank'), 'onyz://newtab')
  assert.equal(normalizeInternal('onyz://unknown'), 'onyz://newtab')
  assert.equal(getInternalTitle('onyz://private'), 'Private Tab')
  assert.equal(getInternalTitle('onyz://version'), 'About Onyz')
})

test('resolveInput handles internal, full URLs, localhost, IPs, domains, and searches', () => {
  assert.equal(resolveInput(''), 'onyz://newtab')
  assert.equal(resolveInput('onyz://history'), 'onyz://history')
  assert.equal(resolveInput('https://github.com/OnyzStudio'), 'https://github.com/OnyzStudio')
  assert.equal(resolveInput('http://example.com'), 'http://example.com')
  assert.equal(resolveInput('localhost:3000/app'), 'http://localhost:3000/app')
  assert.equal(resolveInput('127.0.0.1:8080'), 'http://127.0.0.1:8080')
  assert.equal(resolveInput('example.com'), 'https://example.com')
  assert.equal(resolveInput('sub.domain.co.uk/test?a=1'), 'https://sub.domain.co.uk/test?a=1')
  assert.equal(resolveInput('onyz browser privacy', 'duckduckgo'), 'https://duckduckgo.com/?q=onyz%20browser%20privacy')
  assert.equal(resolveInput('hello world', 'google'), 'https://www.google.com/search?q=hello%20world')
  assert.equal(resolveInput('hello', 'brave'), 'https://search.brave.com/search?q=hello')
  assert.equal(resolveInput('hello', 'startpage'), 'https://www.startpage.com/do/search?q=hello')
  assert.equal(resolveInput('hello', 'nonexistent'), 'https://duckduckgo.com/?q=hello')
  assert.ok(Object.keys(SEARCH_ENGINES).length === 4)
})

test('getHostname, isLocalHost, isSafeExternalUrl', () => {
  assert.equal(getHostname('https://Sub.Example.COM/path'), 'sub.example.com')
  assert.equal(getHostname('onyz://newtab'), '')
  assert.equal(getHostname('not a url'), '')
  assert.equal(isLocalHost('localhost'), true)
  assert.equal(isLocalHost('127.0.0.1'), true)
  assert.equal(isLocalHost('192.168.1.5'), true)
  assert.equal(isLocalHost('10.0.0.1'), true)
  assert.equal(isLocalHost('172.16.0.2'), true)
  assert.equal(isLocalHost('printer.local'), true)
  assert.equal(isLocalHost('example.com'), false)
  assert.equal(isSafeExternalUrl('https://example.com'), true)
  assert.equal(isSafeExternalUrl('http://example.com'), true)
  assert.equal(isSafeExternalUrl('javascript:alert(1)'), false)
  assert.equal(isSafeExternalUrl('file:///C:/Windows'), false)
})
