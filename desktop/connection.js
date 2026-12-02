const input = document.querySelector('#origin')
const button = document.querySelector('button')
const output = document.querySelector('output')
window.connection.read().then(data => {
  if (!data) return
  input.value = data.origin
  output.value = data.error
  input.focus()
  input.select()
})
document.querySelector('form').addEventListener('submit', async event => {
  event.preventDefault()
  button.disabled = true
  button.textContent = '连接中…'
  output.value = ''
  try {output.value = await window.connection.save(input.value)}
  catch {output.value = '连接未完成，请重新尝试。'}
  finally {button.disabled = false; button.textContent = '连接'}
})
